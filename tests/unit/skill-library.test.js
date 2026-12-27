// tests/unit/skill-library.test.js — Vitest / data-only imports, local SQLite and profile drafts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BROWSER_MCP, BROWSER_SKILL, MAX_SKILL_CHARS, appendSkill, parseSkill } from "@/shared/utils/skillLibrary.js";

const markdown = { filename: "SKILL.md", text: "---\r\nname: 'Kiểm thử'\r\ndescription: browse\r\n---\r\n# Tiêu đề\r\n    giữ nguyên\r\n" };
const config = { filename: "tools.json", text: JSON.stringify({ mcpServers: { sample: { command: "tool", args: ["stdio"], env: { KEY: "${API_KEY}" } } } }) };

describe("skill formats", () => {
  it("preserves literal content and reads names without evaluating YAML", () => {
    expect(parseSkill(markdown)).toEqual({ ...markdown, kind: "skill", name: "Kiểm thử" });
    expect(parseSkill({ filename: "example.markdown", text: "# Title\n\n<iframe>" }).name).toBe("Title");
    expect(parseSkill({ filename: "summary.md", text: "no heading" }).name).toBe("summary");
    expect(parseSkill(BROWSER_SKILL).name).toBe("agent-browser");
    expect(parseSkill(BROWSER_MCP).kind).toBe("mcp");
    expect(parseSkill(config)).toMatchObject({ kind: "mcp", name: "sample" });
    expect(parseSkill({ filename: "test.json", text: '{"url":"https://example.com/mcp"}' }).name).toBe("test");
  });
  it.each([
    ["../demo.md", "a", "type"], ["go.sh", "text", "type"], ["a.md", "\0", "empty"],
    ["a.md", " ", "empty"], ["a.md", "m".repeat(MAX_SKILL_CHARS + 1), "length"],
    ["a.json", "{", "mcp"], ["a.json", "{}", "mcp"], ["a.json", '{"mcpServers":{}}', "mcp"],
    ["a.json", '{"url":"file:///home"}', "mcp"], ["a.json", '{"command":"cmd","args":[3]}', "mcp"],
    ["a.json", '{"command":"cmd","env":{"TOKEN":"example"}}', "secrets"],
  ])("rejects invalid file %s (%#)", (filename, text, message) => {
    expect(() => parseSkill({ filename, text })).toThrow(message);
  });
  it("appends without replacing or silently clipping profile rules", () => {
    expect(appendSkill("# Existing", parseSkill(markdown))).toBe(`# Existing\n\n${markdown.text}`);
    expect(() => appendSkill("", parseSkill(config))).toThrow("type");
    expect(() => appendSkill("x".repeat(MAX_SKILL_CHARS), BROWSER_SKILL)).toThrow("length");
  });
});

describe("skill dashboard API", () => {
  let dir, routes, db;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "vela-skills-"));
    vi.stubEnv("DATA_DIR", dir);
    routes = await import("@/app/api/skills/route.js");
    db = await (await import("@/lib/db/driver.js")).getAdapter();
  });
  afterAll(() => {
    db?.close();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });
  const request = (method, files, query = "") => routes[method](new Request(`http://localhost/api/skills${query}`, {
    method, headers: { "content-type": "application/json", "x-vela-skill": "1" },
    body: files === undefined ? undefined : JSON.stringify({ files }),
  }));
  it("requires the dashboard header, limits the body and rejects a bad batch atomically", async () => {
    expect((await routes.POST(new Request("http://localhost/api/skills", { method: "POST" }))).status).toBe(403);
    expect((await request("POST", [{ filename: "big.md", text: "x".repeat(1048577) }])).status).toBe(413);
    expect((await request("POST", [markdown, { filename: "a.exe", text: "x" }])).status).toBe(400);
    expect((await request("POST", [markdown, markdown])).status).toBe(409);
    expect((await request("POST", [BROWSER_SKILL])).status).toBe(409);
    expect(await (await request("GET")).json()).toEqual({ items: [] });
  });
  it("stores both kinds, limits list to metadata, reads by ID and deletes only the requested entry", async () => {
    expect((await request("POST", [markdown, config])).status).toBe(201);
    expect((await request("POST", [config])).status).toBe(409);
    const { items } = await (await request("GET")).json();
    expect(items).toHaveLength(2);
    expect(items.every(entry => !("text" in entry))).toBe(true);
    const id = items.find(entry => entry.kind === "skill").id;
    const query = `?id=${id}`;
    expect((await (await request("GET", undefined, query)).json()).item.text).toBe(markdown.text);
    expect((await request("DELETE", undefined, query)).status).toBe(200);
    expect((await request("GET", undefined, query)).status).toBe(404);
    expect((await request("DELETE", undefined, "?id=agent-browser")).status).toBe(404);
    expect((await (await request("GET")).json()).items).toHaveLength(1);
  });
});
