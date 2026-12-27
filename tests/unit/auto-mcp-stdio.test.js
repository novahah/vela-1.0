// Exercise the real launcher and a long-lived stdio client against a disposable WAL library.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseSkill } from "@/shared/utils/skillLibrary.js";

const cli = fileURLToPath(new URL("../../cli/cli.js", import.meta.url));
const skill = parseSkill({ filename: "private-filename.md", text: "---\nname: guide\ndescription: Kiểm thử\n---\n# Body only on request\n" });
const other = parseSkill({ filename: "other.md", text: "# Not selected\nprivate" });
const mcp = parseSkill({ filename: "tools.json", text: '{"command":"never-run-this"}' });
const id = randomUUID(), otherId = randomUUID(), mcpId = randomUUID();
let home, env, client, lines, closed, db, seq;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "vela-stdio-"));
  env = { HOME: home, USERPROFILE: home, DATA_DIR: join(home, "library") };
  seq = 0;
});
afterEach(async () => {
  if (client) {
    client.stdin.end();
    const [code] = await closed;
    client = null;
    expect(code).toBe(0);
  }
  db?.close();
  db = null;
  rmSync(home, { recursive: true, force: true });
});

function put(scope, key, value) {
  db.prepare("INSERT OR REPLACE INTO kv VALUES(?,?,?)").run(scope, key, JSON.stringify(value));
}
function settings(enabled, skillIds = [id]) {
  put("autoSkills", "settings", { enabled, skillIds });
}
function seed() {
  mkdirSync(join(env.DATA_DIR, "db"), { recursive: true });
  db = new DatabaseSync(join(env.DATA_DIR, "db", "data.sqlite"));
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE kv(scope TEXT, key TEXT, value TEXT, PRIMARY KEY(scope,key))");
  for (const [key, item] of [[id, skill], [otherId, other], [mcpId, mcp]]) {
    put("skillLibrary", key, { ...item, createdAt: Date.now() });
  }
  settings(true);
}

async function send(frame) {
  client.stdin.write(frame + "\n");
  const line = await lines.next();
  expect(line.done).toBe(false);
  return JSON.parse(line.value);
}
async function rpc(method, params = {}) {
  const id = ++seq;
  const response = await send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
  expect(response).toMatchObject({ jsonrpc: "2.0", id });
  return response;
}
const list = () => rpc("tools/call", { name: "vela_list_skills" });
const read = id => rpc("tools/call", { name: "vela_read_skill", arguments: { id } });
async function connect() {
  client = spawn(process.execPath, [cli, "skills", "mcp"], { env, cwd: home });
  lines = createInterface({ input: client.stdout })[Symbol.asyncIterator]();
  closed = once(client, "close");
  const response = await rpc("initialize", {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" },
  });
  expect(response.result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} } });
  client.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
}

describe("vela skills mcp", () => {
  it("serves metadata then one complete guide without touching the active launcher", async () => {
    seed();
    const pid = join(env.DATA_DIR, "launcher.pid");
    const record = JSON.stringify({ cliPid: process.pid, serverPid: process.pid, port: 20128, exe: "fixture" });
    writeFileSync(pid, record);
    const snapshot = db.prepare("SELECT * FROM kv").all();
    await connect();
    const { result } = await rpc("tools/list");
    expect(result.tools.map(t => t.name)).toEqual(["vela_list_skills", "vela_read_skill"]);
    expect(result.tools.every(t => t.annotations.readOnlyHint)).toBe(true);
    expect(JSON.stringify(result)).not.toContain("Body only on request");
    const metadata = await list();
    expect(JSON.parse(metadata.result.content[0].text)).toEqual([{ id, name: "guide", description: "Kiểm thử" }]);
    expect((await read(id)).result.content).toEqual([{ type: "text", text: skill.text }]);
    for (const key of [otherId, mcpId, randomUUID()]) {
      const blocked = await read(key);
      expect(blocked.result.isError).toBe(true);
      expect(JSON.stringify(blocked)).not.toMatch(/private|never-run|\.json|\.md/);
    }
    expect(db.prepare("SELECT * FROM kv").all()).toEqual(snapshot);
    expect(readFileSync(pid, "utf8")).toBe(record);
  });

  it("checks current eligibility and deletion on the same connection, even for known IDs", async () => {
    seed();
    await connect();
    expect((await read(id)).result.isError).toBe(false);
    settings(false);
    expect((await read(id)).result.isError).toBe(true);
    expect((await list()).result.content[0].text).toBe("[]");
    settings(true, [otherId]);
    expect((await read(id)).result.isError).toBe(true);
    expect((await read(otherId)).result.content[0].text).toBe(other.text);
    db.prepare("DELETE FROM kv WHERE scope='skillLibrary' AND key=?").run(otherId);
    expect((await read(otherId)).result.isError).toBe(true);
    settings(true, [mcpId]);
    expect((await read(mcpId)).result.isError).toBe(true);
  });

  it("serves a complete maximum-size guide but not larger data or renamed MCP JSON", async () => {
    seed();
    const body = "ñ".repeat(65_536);
    put("skillLibrary", id, { ...skill, text: body });
    await connect();
    expect((await read(id)).result.content[0].text).toBe(body);
    for (const text of [body + "x", mcp.text]) {
      const key = randomUUID();
      put("skillLibrary", key, { ...skill, text });
      settings(true, [key]);
      expect((await read(key)).result.isError).toBe(true);
      expect((await list()).result.content[0].text).toBe("[]");
    }
  });

  it("does not infer consent for custom uploads from missing or malformed preferences", async () => {
    seed();
    db.exec("DELETE FROM kv WHERE scope='autoSkills'");
    await connect();
    expect((await list()).result.content[0].text).toBe("[]");
    expect((await read(id)).result.isError).toBe(true);
    settings("true");
    expect((await read(id)).result.isError).toBe(true);
    settings(true);
    expect((await read(id)).result.content[0].text).toBe(skill.text);
  });

  it("rejects invalid arguments, oversized lines and unsupported methods without losing framing", async () => {
    seed();
    await connect();
    expect((await send("not-json")).error.code).toBe(-32700);
    expect((await send("x".repeat(100000))).error.code).toBe(-32600);
    expect((await rpc("resources/read")).error.code).toBe(-32601);
    expect((await rpc("tools/call", { name: "unknown" })).error.code).toBe(-32602);
    expect((await read("../non-skill")).error.code).toBe(-32602);
    expect((await rpc("tools/call", { name: "vela_read_skill", arguments: { id, path: home } })).error.code).toBe(-32602);
    expect((await rpc("ping")).result).toEqual({});
    expect((await read(id)).result.content[0].text).toBe(skill.text);
  });

  it("fails closed on missing storage without creating files or returning data paths", async () => {
    await connect();
    for (const response of [await list(), await read(id)]) {
      expect(response.result.isError).toBe(true);
      expect(JSON.stringify(response)).not.toContain(home);
    }
    expect(readdirSync(home)).toEqual([]);
  });

  it("provides offline help and never launches on bad arguments", () => {
    const invoke = (...args) => spawnSync(process.execPath, [cli, ...args], { env, encoding: "utf8" });
    expect(invoke("--help").stdout).toContain("skills mcp");
    expect(invoke("skills", "--help").stdout).toContain("DATA_DIR");
    expect(invoke("skills", "mcp", "--port", "123").status).toBe(1);
    expect(readdirSync(home)).toEqual([]);
  });
});
