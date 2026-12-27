// tests/unit/agent-profiles-ui.test.js — local draft and API contracts.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TEXT_LIMIT, findConflicts, moveProfile, newProfile, prepareSave, profileSettings, readMarkdown, targetCount,
} from "@/app/(dashboard)/dashboard/agent-profiles/editor.js";
import { aliasRows, createAlias, readCatalog } from "@/app/(dashboard)/dashboard/agent-profiles/catalog.js";

const config = (profiles = []) => ({ enabled: true, globalRules: "# Quy tắc chung\n", profiles });
const sample = overrides => ({ ...newProfile(), name: "Reviewer", system: "Review code", ...overrides });
const fetchStub = () => {
  const stub = vi.fn();
  vi.stubGlobal("fetch", stub);
  return stub;
};
afterEach(() => vi.unstubAllGlobals());

describe("Agent Profiles editor", () => {
  it("preserves Vietnamese Markdown, creates unique IDs, and trims only the name", () => {
    const first = sample({ name: "  Rà soát  ", rules: "# Kiểm thử\n\n    giữ thụt lề\n", aliases: ["reviewer"] });
    const second = sample({ enabled: false, aliases: ["writer"] });
    const draft = config([first, second]);
    expect(first.id).not.toBe(second.id);
    expect(prepareSave(draft)).toEqual({ agentProfiles: config([{ ...first, name: "Rà soát" }, second]) });
    expect(first.name).toBe("  Rà soát  ");
  });

  it("flags exact duplicate targets only among enabled nonempty profiles", () => {
    const first = sample({ models: ["cx/a"], aliases: ["reviewer"], combos: ["pool"] });
    const second = sample({ models: ["cx/a"], aliases: ["writer"], combos: ["Pool"] });
    const other = sample({ models: ["reviewer"], aliases: ["Writer"] });
    const disabled = sample({ enabled: false, aliases: ["reviewer"] });
    const blank = sample({ system: "  ", combos: ["pool"] });
    expect(targetCount(first)).toBe(3);
    expect(findConflicts([first, second, other, disabled, blank])).toEqual(new Map([
      [first.id, new Set(["cx/a"])], [second.id, new Set(["cx/a"])],
    ]));
  });

  it("updates priority immutably and cannot move past the ends", () => {
    const a = sample();
    const b = sample();
    const c = sample();
    const rows = [a, b, c];
    expect(moveProfile(rows, b.id, 1)).toEqual([a, c, b]);
    expect(moveProfile(rows, b.id, -1)).toEqual([b, a, c]);
    expect(moveProfile(rows, c.id, 1)).toBe(rows);
    expect(moveProfile(rows, a.id, -1)).toBe(rows);
    expect(rows).toEqual([a, b, c]);
  });

  it("locates invalid fields and rejects oversized UTF-8 settings", () => {
    const first = sample({ name: "  " });
    expect(prepareSave(config([first]))).toEqual({ error: "name", id: first.id });
    expect(prepareSave(config([sample({ rules: "a".repeat(TEXT_LIMIT + 1) })])).error).toBe("length");
    const profiles = Array.from({ length: 6 }, () => sample({ rules: "ồ".repeat(TEXT_LIMIT) }));
    expect(prepareSave(config(profiles)).error).toBe("size");
  });

  it("reads local Markdown literally and never resolves linked images or HTML", async () => {
    const fetch = fetchStub();
    const text = "# Bài viết\n![image](https://example.invalid/a)\n<b>raw text</b>";
    expect(await readMarkdown(new File([text], "AGENTS.MD"))).toEqual({ text });
    expect(await readMarkdown(new File(["  "], "agen.md"))).toEqual({ error: "empty" });
    expect(await readMarkdown(new File([text], "example.txt"))).toEqual({ error: "type" });
    expect(await readMarkdown(new File([new Uint8Array([255])], "bad.md"))).toEqual({ error: "encoding" });
    expect(await readMarkdown(new File(["a".repeat(TEXT_LIMIT + 1)], "big.md"))).toEqual({ error: "length" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("loads, patches only agentProfiles, and respects the server response", async () => {
    const draft = config([sample()]);
    const fetch = fetchStub().mockResolvedValueOnce(Response.json({ agentProfiles: config(), customPromptEnabled: true }))
      .mockResolvedValueOnce(Response.json({ agentProfiles: draft, customPromptEnabled: true }));
    expect(await profileSettings()).toEqual(config());
    expect(await profileSettings({ agentProfiles: draft })).toEqual(draft);
    expect(fetch).toHaveBeenLastCalledWith("/api/settings", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ agentProfiles: draft }) }));
  });

  it("does not treat broken load or validation errors as empty/saved settings", async () => {
    fetchStub().mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({ error: "Invalid profile" }, { status: 400 }));
    await expect(profileSettings()).rejects.toThrow();
    await expect(profileSettings({ agentProfiles: config() })).rejects.toMatchObject({ validation: "Invalid profile" });
  });
});

describe("Agent Profiles target selection", () => {
  it("keeps multiple aliases for one model and nested model names", () => {
    expect(aliasRows({ a: "cx/p/m", b: { provider: "cx", model: "p/m" }, bad: "missing", "cx/m": "a/b" })).toEqual([
      { value: "a", detail: "cx/p/m" }, { value: "b", detail: "cx/p/m" },
    ]);
  });

  it("loads only cached dashboard sources, including custom prefixes, and skips non-chat combos", async () => {
    const provider = "openai-compatible-chat-example";
    const responses = {
      "/api/providers?include=models": { connections: [{ provider }], liveModels: {} },
      "/api/provider-nodes": { nodes: [{ id: provider, name: "Local", prefix: "local" }] },
      "/api/models/custom": { models: [{ providerAlias: provider, id: "x/y", type: "llm" }] },
      "/api/models/alias": { aliases: { writer: "local/x/y" } },
      "/api/models/disabled": { disabled: {} },
      "/api/combos": { combos: [{ name: "fallback", models: ["local/x/y"] }, { name: "voice", kind: "tts" }] },
    };
    const fetch = fetchStub().mockImplementation(path => Promise.resolve(Response.json(responses[path])));
    const catalog = await readCatalog();
    expect(catalog.partial).toBe(false);
    expect(catalog.models.map(m => m.value)).toContain("local/x/y");
    expect(catalog.aliases.map(a => a.value)).toEqual(["writer"]);
    expect(catalog.combos.map(c => c.value)).toEqual(["fallback"]);
    expect(fetch.mock.calls.map(([path]) => path).sort()).toEqual(Object.keys(responses).sort());
  });

  it.each(["openai-compatible-chat-example", "local"])("skips wildcard-disabled provider %s", async key => {
    const provider = "openai-compatible-chat-example";
    const responses = {
      "/api/providers?include=models": { connections: [{ provider }] },
      "/api/provider-nodes": { nodes: [{ id: provider, name: "Local", prefix: "local" }] },
      "/api/models/custom": { models: [{ providerAlias: provider, id: "x/y", type: "llm" }] },
      "/api/models/disabled": { disabled: { [key]: ["*"] } },
    };
    fetchStub().mockImplementation(path => Promise.resolve(Response.json(responses[path] || {})));
    const catalog = await readCatalog();
    expect(catalog.partial).toBe(false);
    expect(catalog.models.map(m => m.value)).not.toContain("local/x/y");
  });

  it("rejects bad aliases, rechecks names and never overwrites aliases or combos", async () => {
    const fetch = fetchStub().mockImplementation(path => Promise.resolve(Response.json(path === "/api/models/alias" ? { aliases: { used: "cx/other" } } : { combos: [{ name: "pool" }] })));
    expect(await createAlias("bad/alias", "cx/m")).toBe("name");
    expect(await createAlias("a", "missing")).toBe("model");
    expect(fetch).not.toHaveBeenCalled();
    expect(await createAlias("used", "cx/m")).toBe("taken");
    expect(await createAlias("pool", "cx/m")).toBe("taken");
    expect(fetch.mock.calls.some(([, options]) => options.method === "PUT")).toBe(false);
  });

  it("creates a second name for the same model through the existing alias API", async () => {
    const fetch = fetchStub().mockResolvedValueOnce(Response.json({ aliases: { reviewer: "cx/m" } }))
      .mockResolvedValueOnce(Response.json({ combos: [] })).mockResolvedValueOnce(Response.json({ success: true }));
    expect(await createAlias("writer", "cx/m")).toBeNull();
    expect(fetch).toHaveBeenLastCalledWith("/api/models/alias", expect.objectContaining({ method: "PUT", body: JSON.stringify({ alias: "writer", model: "cx/m" }) }));
  });
});
