import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DRAFT_LIMIT, requestDraft, reviewDraft, saveDraft } from "@/app/(dashboard)/dashboard/skills/composer.js";
import { library, upload } from "@/app/(dashboard)/dashboard/skills/library.js";

const draft = "---\nname: bien-ban-hop\ndescription: Tổng hợp quyết định trong cuộc họp\n---\n# Biên bản\nLiệt kê thời hạn.";
const input = { model: "example/chat", prompt: "Soạn biên bản" };
afterEach(() => vi.unstubAllGlobals());

describe("Vela skill drafts", () => {
  it("sends edits to same-origin chat and accepts fenced Markdown without saving", async () => {
    const chat = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: `\`\`\`markdown\n${draft}\n\`\`\`` } }] }));
    vi.stubGlobal("fetch", chat);
    const edited = draft + "\nGhi rõ người phụ trách.";
    const signal = new AbortController().signal;
    expect(await requestDraft({ ...input, previous: "Lập bảng", draft: edited, signal, apiKey: " fixture-only " })).toBe(draft);
    expect(chat).toHaveBeenCalledTimes(1);
    const [url, options] = chat.mock.calls[0];
    expect(url).toBe("/v1/chat/completions");
    expect(options).toMatchObject({ method: "POST", mode: "same-origin", redirect: "error", signal });
    expect(new Headers(options.headers).get("authorization")).toBe("Bearer fixture-only");
    expect(options.body).not.toContain("fixture-only");
    expect(JSON.parse(options.body)).toEqual({ model: input.model, stream: false, messages: [
      { role: "system", content: expect.any(String) }, { role: "user", content: "Lập bảng" },
      { role: "assistant", content: edited }, { role: "user", content: input.prompt },
    ] });
  });

  it.each([401, 403, 503])("does not retry or disclose provider errors on HTTP %i", async status => {
    const chat = vi.fn().mockResolvedValue(Response.json({ error: "private diagnostic" }, { status }));
    vi.stubGlobal("fetch", chat);
    const code = status === 503 ? "model" : "access";
    await expect(requestDraft(input)).rejects.toMatchObject({ skillCode: code, message: code });
    expect(chat).toHaveBeenCalledTimes(1);
    expect(new Headers(chat.mock.calls[0][1].headers).has("authorization")).toBe(false);
  });

  it.each([
    { message: { content: draft }, finish_reason: "length" },
    { message: { content: draft, tool_calls: [{ name: "ignored" }] } },
    { message: { content: null } },
  ])("rejects truncated, tool or empty replies (%#)", async choice => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ choices: [choice] })));
    await expect(requestDraft(input)).rejects.toMatchObject({ skillCode: "draft" });
  });

  it.each(["{}", "# No metadata", draft + "\0", draft.replace("bien-ban-hop", "../bad"),
    draft.replace(/description:.*/, "description: "), draft.replace(/# Biên bản[\s\S]+/, " "),
    draft.replace(/description:.*/, `description: ${"a".repeat(513)}`), draft.padEnd(DRAFT_LIMIT + 1)])(
    "rejects invalid Markdown before storage (%#)", async text => {
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      await expect(saveDraft(text, true)).rejects.toThrow();
      expect(fetch).not.toHaveBeenCalled();
    });

  it("preserves literal content and accepts the Auto Skill size boundary", () => {
    const text = draft.replaceAll("\n", "\r\n").padEnd(DRAFT_LIMIT, "x");
    expect(reviewDraft(text)).toEqual({ filename: "SKILL.md", kind: "skill", name: "bien-ban-hop", text });
  });
});

describe("Vela composer with isolated library and Auto Skill routes", () => {
  let dir, db, skills, auto;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "vela-skill-composer-"));
    vi.stubEnv("DATA_DIR", dir);
    vi.stubEnv("HOME", dir);
    skills = await import("@/app/api/skills/route.js");
    auto = await import("@/app/api/skills/auto/route.js");
    db = await (await import("@/lib/db/driver.js")).getAdapter();
  });
  afterAll(() => {
    db?.close();
    vi.unstubAllEnvs();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  async function route(path, init) {
    const req = new Request(`http://localhost${path}`, init);
    expect(req.headers.get("x-vela-skill")).toBe("1");
    expect(req.headers.has("authorization")).toBe(false);
    const pathname = new URL(req.url).pathname;
    expect(["/api/skills", "/api/skills/auto"]).toContain(pathname);
    return (pathname === "/api/skills" ? skills : auto)[req.method](req);
  }

  it("saves without enabling, preserves earlier choices on activation, and previews local matches", async () => {
    vi.stubGlobal("fetch", route);
    const prior = draft.replace("bien-ban-hop", "orchid-list").replace(/description:.*/, "description: Orchid varieties");
    const before = await library("/auto");
    expect(await saveDraft(prior, false)).toBe("saved");
    const after = await library("/auto");
    expect(after).toMatchObject({ enabled: before.enabled, skillIds: before.skillIds });
    const oldId = after.options.find(item => item.name === "orchid-list").id;
    await library("/auto", { method: "PUT", body: JSON.stringify({ enabled: false, skillIds: [oldId] }) });
    expect(await saveDraft(draft, true)).toBe("enabled");
    const current = await library("/auto");
    const id = current.options.find(item => item.name === "bien-ban-hop").id;
    expect(current).toMatchObject({ enabled: true, skillIds: [oldId, id] });
    expect((await library(`?id=${id}`)).item.text).toBe(draft);
    expect(await library("/auto", { method: "POST", body: JSON.stringify({ text: "Tổng hợp quyết định" }) })).toEqual({ names: ["bien-ban-hop"] });
    await expect(saveDraft(draft, true)).rejects.toMatchObject({ skillCode: "duplicate" });
    expect(await library("/auto")).toEqual(current);
  });

  it("activates uploaded Markdown only by choice, excluding MCP and preserving selections", async () => {
    vi.stubGlobal("fetch", route);
    const before = await library("/auto");
    const file = name => new File([draft.replace("bien-ban-hop", name)], name + ".md");
    expect(await upload([file("not-selected")])).toBe("saved");
    expect((await library("/auto")).skillIds).toEqual(before.skillIds);
    const mcp = new File(['{"command":"fixture"}'], "tools.json");
    expect(await upload([file("foo-one"), mcp, file("bar-two")], true)).toBe("enabled");
    const after = await library("/auto");
    expect(after.skillIds.slice(0, -2)).toEqual(before.skillIds);
    expect(after.skillIds.slice(-2).map(id => after.options.find(row => row.id === id).name)).toEqual(["foo-one", "bar-two"]);
    const large = new File(["z".repeat(16_385)], "large.md");
    expect(await upload([file("another"), large], true)).toBe("partial");
    expect((await library("/auto")).skillIds).toEqual(after.skillIds);
  });

  it.each(["mismatch", "denied"])("reports partial success without retrying the upload: %s", async reason => {
    const name = `partial-${reason}`;
    const calls = vi.fn(async (path, init) => {
      if (reason === "mismatch" && path.startsWith("/api/skills?id=")) return Response.json({ item: { text: "changed" } });
      if (reason === "denied" && init.method === "PUT") return new Response(null, { status: 403 });
      return route(path, init);
    });
    vi.stubGlobal("fetch", calls);
    const before = await library("/auto");
    expect(await saveDraft(draft.replace("bien-ban-hop", name), true)).toBe("partial");
    const after = await library("/auto");
    expect(after).toMatchObject({ enabled: before.enabled, skillIds: before.skillIds });
    expect(after.options.filter(row => row.name === name)).toHaveLength(1);
    expect(calls.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
    expect(calls.mock.calls.filter(([, init]) => init.method === "PUT")).toHaveLength(reason === "denied" ? 1 : 0);
  });
});
