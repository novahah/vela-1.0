// A restore replaces the entire configuration. Never use an existing database here.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "vela-restore-"));
vi.stubEnv("DATA_DIR", dir);
vi.stubEnv("HOME", dir);
vi.stubEnv("INITIAL_PASSWORD", "preview-local-only");
const db = await import("@/lib/db/index.js");
const { getAdapter } = await import("@/lib/db/driver.js");
const { GET, POST } = await import("@/app/api/settings/database/route.js");
const { readConfigBackup } = await import("@/shared/utils/configBackup.js");
const agentProfiles = { enabled: true, globalRules: "", profiles: [{
  id: "editor", name: "Biên tập", enabled: true, system: "", rules: "  # Mẫu\n",
  models: ["test/demo"], aliases: [], combos: [],
}] };
const key = { id: "test-1", key: "fixture-only", isActive: false, note: "local test", name: "Test",
  access: { restricted: true, allow: ["test/demo"] }, limit: { type: "tokens", value: 250, reset: "weekly" },
  expiresAt: "2025-01-01T00:00:00.000Z" };
let empty;

beforeAll(async () => {
  empty = await db.exportDb();
});

afterAll(async () => {
  (await getAdapter()).close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("Vela configuration backups", () => {
  it.each([
    [key.limit, key.expiresAt],
    [{ type: "usd", value: 1.25, reset: "monthly" }, null],
    [null, "2034-02-03T01:23:45.000Z"],
  ])("keeps access, activation, quota and expiry on a JSON round trip (%#)", async (limit, expiresAt) => {
    await db.importDb({ ...empty, apiKeys: [key] });
    const saved = await db.updateApiKey(key.id, { limit, expiresAt });
    const snapshot = JSON.parse(JSON.stringify(await db.exportDb()));
    await db.importDb(empty);
    await db.importDb(snapshot);
    expect(await db.getApiKeyById(key.id)).toEqual(saved);
    expect(snapshot.apiKeys).toEqual([saved]);
  });

  it("loads a pre-1.0.4 export without inventing limits, keeping profiles and zero priority", async () => {
    const legacy = { id: key.id, key: key.key, isActive: false, access: key.access };
    const conn = { id: "connection", provider: "test", authType: "apikey", priority: 0, isActive: false };
    const result = await db.importDb({ ...empty, settings: { agentProfiles }, apiKeys: [legacy], providerConnections: [conn] });
    expect((await db.getSettings()).agentProfiles).toEqual(agentProfiles);
    expect(await db.getApiKeyById(key.id)).toMatchObject({ ...legacy, limit: null, expiresAt: null });
    expect(result.providerConnections[0]).toMatchObject(conn);
  });

  it("uses restored prices immediately even if the dashboard just read the previous prices", async () => {
    await db.updatePricing({ test: { demo: { input: 9 } } });
    expect((await db.getPricing()).test.demo.input).toBe(9);
    await db.importDb({ ...empty, pricing: { test: { demo: { input: 2 } } } });
    expect((await db.getPricing()).test.demo.input).toBe(2);
  });

  it.each([
    ["empty object", () => ({})],
    ["unrelated JSON", () => ({ name: "not a Vela backup" })],
    ["missing collection", s => { delete s.proxyPools; return s; }],
    ["wrong collection type", s => ({ ...s, providerNodes: "" })],
    ["bad map", s => ({ ...s, modelAliases: [] })],
    ["malformed profile", s => ({ ...s, settings: { agentProfiles: { enabled: true } } })],
    ["missing row id", s => ({ ...s, providerNodes: [{ name: "missing" }] })],
    ["invalid key state", s => ({ ...s, apiKeys: [{ ...key, isActive: "false" }] })],
    ["invalid limit", s => ({ ...s, apiKeys: [{ ...key, limit: { ...key.limit, value: -1 } }] })],
    ["invalid expiry", s => ({ ...s, apiKeys: [{ ...key, expiresAt: "not a date" }] })],
    ["duplicate key", s => ({ ...s, apiKeys: [key, { ...key, id: "other" }] })],
    ["duplicate id", s => ({ ...s, proxyPools: [{ id: "pool" }, { id: "pool" }] })],
    ["duplicate combo name", s => ({ ...s, combos: ["a", "b"].map(id => ({ id, name: "same", models: [] })) })],
    ["duplicate model", s => ({ ...s, customModels: ["a", "b"].map(name => ({ providerAlias: "test", id: "demo", name })) })],
  ])("refuses %s without changing existing data", async (_label, change) => {
    await db.updateSettings({ agentProfiles });
    await db.setModelAlias("keep", "test/demo");
    const before = await db.exportDb();
    await expect(db.importDb(change(structuredClone(empty)))).rejects.toThrow();
    expect(await db.exportDb()).toEqual(before);
  });

  it("rolls back all collections on a write failure after validation", async () => {
    await db.setModelAlias("keep", "test/demo");
    const before = await db.exportDb();
    const adapter = await getAdapter();
    const run = adapter.run.bind(adapter);
    const write = vi.spyOn(adapter, "run").mockImplementation((sql, params) => {
      if (sql.includes("INSERT INTO combos")) throw new Error("fixture write failure");
      return run(sql, params);
    });
    try {
      await expect(db.importDb({ ...empty, apiKeys: [key], combos: [{ id: "a", name: "c", models: [] }] }))
        .rejects.toThrow("fixture write failure");
    } finally {
      write.mockRestore();
    }
    expect(await db.exportDb()).toEqual(before);
  });

  it("previews counts and flags legacy keys without exposing the payload in the summary", async () => {
    const legacy = { id: key.id, key: key.key, isActive: false };
    const file = entry => new Blob([JSON.stringify({ ...empty, settings: { agentProfiles },
      providerConnections: [{ id: "conn", provider: "test" }], apiKeys: [entry], proxyPools: [{ id: "p" }] })]);
    const current = await readConfigBackup(file(key));
    expect(current.summary).toEqual({ connections: 1, profiles: 1, keys: 1, pools: 1, legacyKeys: false });
    expect(current.payload.apiKeys[0]).toEqual(key);
    expect((await readConfigBackup(file(legacy))).summary.legacyKeys).toBe(true);
    expect((await readConfigBackup(file({ ...key, limit: null, expiresAt: null }))).summary.legacyKeys).toBe(false);
  });

  it("rejects malformed or non-UTF-8 files before confirmation", async () => {
    for (const content of ["null", "{}", "[]", "{", new Uint8Array([255, 254]),
      JSON.stringify({ ...empty, apiKeys: [key, { ...key, id: "other" }] })]) {
      await expect(readConfigBackup(new Blob([content]))).rejects.toThrow();
    }
  });

  it("restores a dashboard download and keeps local skill selections separate", async () => {
    const library = await import("@/lib/db/repos/skillsRepo.js");
    const { getAutoSkillSettings } = await import("@/lib/autoSkills.js");
    await library.addSkills([{ filename: "local-only.md", text: "# Local library" }]);
    const [{ id }] = await library.listSkills();
    const policy = { enabled: true, skillIds: [id] };
    await library.saveAutoSkillSettings(policy);
    await db.importDb({ ...empty, settings: { agentProfiles }, apiKeys: [key] });
    const url = "http://localhost/api/settings/database";
    const password = "preview-local-only";
    const download = await GET(new Request(url, { headers: { "x-9r-password": password } }));
    expect(download.status).toBe(200);
    expect(download.headers.get("cache-control")).toBe("no-store");
    const { payload, summary } = await readConfigBackup(await download.blob());
    expect(summary.legacyKeys).toBe(false);
    expect(JSON.stringify(payload)).not.toContain(id);
    await db.importDb(empty);
    const result = await POST(new Request(url, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, password }) }));
    expect(result.status).toBe(200);
    expect(await db.exportDb()).toEqual(payload);
    expect(await getAutoSkillSettings()).toEqual(policy);
  });

  it("returns a 400 for a non-backup without echoing submitted data", async () => {
    await db.setModelAlias("keep", "test/demo");
    const before = await db.exportDb();
    const response = await POST(new Request("http://localhost/api/settings/database", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "preview-local-only", name: "fixture-not-a-backup" }),
    }));
    expect(response.status).toBe(400);
    const result = await response.json();
    expect(result.error).toMatch(/backup/i);
    expect(result.error).not.toContain("fixture-not-a-backup");
    expect(await db.exportDb()).toEqual(before);
  });
});

it("restores Ruler from a backup, rejects an invalid replacement and accepts old backups", async () => {
  const ruler = { enabled: true, text: "Keep the test Markdown.\n" };
  await db.importDb({ ...empty, settings: { ruler } });
  expect((await db.exportDb()).settings.ruler).toEqual(ruler);
  await expect(db.importDb({ ...empty, settings: { ruler: { enabled: true, text: "" } } })).rejects.toThrow();
  expect((await db.getSettings()).ruler).toEqual(ruler);
  await db.importDb({ ...empty, settings: {} });
  expect((await db.getSettings()).ruler).toEqual({ enabled: false, text: "" });
});
