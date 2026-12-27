// Exercise the same local browser helper, API route and SQLite selector used by the dashboard.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { library } from "@/app/(dashboard)/dashboard/skills/library.js";

const path = "/api/skills/auto";
const headers = { "Content-Type": "application/json", "X-Vela-Skill": "1" };

describe("Auto Skill dashboard", () => {
  let dir, routes, db, markdown, mcp, disguised;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "vela-auto-ui-"));
    vi.stubEnv("DATA_DIR", dir);
    vi.stubEnv("HOME", dir);
    routes = await import("@/app/api/skills/auto/route.js");
    db = await (await import("@/lib/db/driver.js")).getAdapter();
    const { addSkills, listSkills } = await import("@/lib/db/repos/skillsRepo.js");
    await addSkills([
      { filename: "local.md", text: "---\nname: orchid-catalog\ndescription: Catalog orchid specimens\n---\nPrivate instructions" },
      { filename: "tools.json", text: '{"command":"example"}' },
      { filename: "renamed.md", text: '{"command":"example"}' },
    ]);
    const items = await listSkills();
    markdown = items.find(item => item.filename === "local.md").id;
    disguised = items.find(item => item.filename === "renamed.md").id;
    mcp = items.find(item => item.kind === "mcp").id;
    vi.stubGlobal("fetch", async (url, init) => {
      expect(url).toBe(path);
      expect(init.cache).toBe("no-store");
      const request = new Request(`http://localhost${url}`, init);
      expect(request.headers.get("x-vela-skill")).toBe("1");
      const response = await routes[request.method](request);
      expect(response.headers.get("cache-control")).toBe("no-store");
      return response;
    });
  });
  afterAll(() => {
    db?.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  function request(method, body, extra = {}) {
    return routes[method](new Request(`http://localhost${path}`, { method, body, headers, ...extra }));
  }
  const save = data => library("/auto", { method: "PUT", body: JSON.stringify(data) });
  const preview = text => library("/auto", { method: "POST", body: JSON.stringify({ text }) });

  it("requires the dashboard header even for settings and previews", async () => {
    for (const method of ["GET", "POST", "PUT"]) {
      const response = await request(method, undefined, { headers: {} });
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("persists opt-ins, previews names only and preserves choices while off", async () => {
    const { skillIds, options } = await library("/auto");
    expect(skillIds).toEqual([]);
    expect(options).toEqual([{ id: markdown, name: "orchid-catalog", chars: expect.any(Number) }]);
    const selected = { enabled: true, skillIds: [markdown] };
    expect(await save(selected)).toEqual(selected);
    expect(await library("/auto")).toEqual({ ...selected, options });
    expect(await preview("Use orchid-catalog")).toEqual({ names: ["orchid-catalog"] });
    expect(await preview("What is two plus two?")).toEqual({ names: [] });
    await save({ ...selected, enabled: false });
    expect(await library("/auto")).toEqual({ ...selected, enabled: false, options });
    expect(await preview("Use orchid-catalog")).toEqual({ names: [] });
    await save({ enabled: true, skillIds: [] });
    expect(await preview("Use orchid-catalog")).toEqual({ names: [] });
  });

  it("rejects invalid selections, MCP and stale IDs without changing settings", async () => {
    const snapshot = await library("/auto");
    for (const data of [
      { enabled: "yes", skillIds: [] }, { enabled: true }, { enabled: true, skillIds: [], text: "x" },
      ...[[mcp], [disguised], [markdown, mcp], [null], [markdown, markdown], ["agent-browser"],
        ["cab48999-982c-44dc-885f-50d690b56fab"], Array(101).fill(markdown)].map(skillIds => ({ enabled: true, skillIds })),
    ]) {
      expect((await request("PUT", JSON.stringify(data))).status).toBe(400);
    }
    expect(await library("/auto")).toEqual(snapshot);
  });

  it("sanitizes storage failures without returning exception details or treating errors as no match", async () => {
    const selector = await import("@/lib/autoSkills.js");
    const failure = vi.spyOn(selector, "selectAutoSkills").mockRejectedValueOnce(new Error("private details"));
    try {
      const response = await request("POST", JSON.stringify({ text: "local query" }));
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "storage" });
    } finally { failure.mockRestore(); }
  });

  it("bounds streamed bytes, declared length and Unicode request size", async () => {
    const large = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(65536));
        controller.enqueue(new Uint8Array(65536));
        controller.close();
      },
    });
    expect((await request("POST", large, { duplex: "half" })).status).toBe(413);
    expect((await request("PUT", "{}", { headers: { ...headers, "content-length": "999999" } })).status).toBe(413);
    expect((await request("POST", JSON.stringify({ text: "ế".repeat(16385) }))).status).toBe(413);
    expect((await request("POST", JSON.stringify({ text: "ế".repeat(16384) }))).status).toBe(200);
  });

  it("rejects non-JSON, bad encoding, blank or non-text previews and overrides", async () => {
    expect((await request("POST", "{}", { headers: { ...headers, "Content-Type": "text/plain" } })).status).toBe(400);
    for (const body of [undefined, new Uint8Array([0xff]), "{", "null", "[]", "{}", ...[
      { text: " " }, { text: null }, { text: ["x"] }, { text: "a\0b" }, { text: "x", skillIds: [markdown] },
    ].map(data => JSON.stringify(data))]) {
      expect((await request("POST", body)).status).toBe(400);
    }
  });
});
