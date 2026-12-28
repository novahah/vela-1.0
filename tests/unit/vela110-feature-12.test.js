import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, expect, it, vi } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "vela-rollback-"));
vi.stubEnv("HOME", dir);
vi.stubEnv("DATA_DIR", dir);
const db = await import("@/lib/db/index.js");
const { getAdapter } = await import("@/lib/db/driver.js");
const adapter = await getAdapter();
const empty = await db.exportDb();

afterAll(() => {
  adapter.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const settings = {
  ruler: { enabled: true, text: "  # Quy tắc\nGiữ nguyên Markdown.\n" },
  agentProfiles: { enabled: true, globalRules: "", profiles: [{
    id: "editor", name: "Biên tập", enabled: true, system: "", rules: "Sửa lỗi.\n",
    models: ["local/demo"], aliases: ["draft"], combos: ["review"],
  }] },
  customPromptConfig: { active: "A", presets: [
    { name: "A", system: "Sample", pairs: [{ user: "one", assistant: "two" }] },
  ] },
};

beforeEach(async () => {
  await db.importDb(empty);
  await db.updateSettings(settings);
  await db.createProviderNode({ id: "node", name: "Local", type: "openai-compatible", prefix: "local" });
  await db.createProxyPool({ id: "pool", name: "Local pool", isActive: false, strictProxy: true });
  await db.createProviderConnection({
    provider: "node", name: "Local", isActive: false, providerSpecificData: { proxyPoolId: "pool" },
  });
  await db.addCustomModel({ providerAlias: "node", id: "demo", caps: { vision: false, reasoning: true } });
  await db.setModelAlias("draft", "local/demo");
  await db.createCombo({ name: "review", models: ["local/demo"] });
  await db.setMitmAliasAll("editor", { default: "local/demo" });
  await db.updatePricing({ local: { demo: { input: 0, output: 0.25 } } });
});

it("round-trips raw settings and linked rows, including a cleared connection name", async () => {
  const [connection] = await db.getProviderConnections();
  await db.updateProviderConnection(connection.id, { name: "" });
  const snapshot = JSON.parse(JSON.stringify(await db.exportDb()));
  expect(snapshot.settings).toEqual(settings);
  expect(snapshot.providerConnections[0].name).toBe("");
  await db.importDb(empty);
  expect(await db.importDb(snapshot)).toEqual(snapshot);
  expect(await db.exportDb()).toEqual(snapshot);
  expect(await db.getSettings()).toMatchObject({ ...settings, customPrompt: "Sample" });
  expect(await db.getProviderConnectionById(connection.id)).toMatchObject({
    provider: "node", isActive: false, providerSpecificData: { proxyPoolId: "pool" },
  });
});

it("preserves empty display fields and null pool status through backup preview", async () => {
  const { readConfigBackup } = await import("@/shared/utils/configBackup.js");
  const [connection] = await db.getProviderConnections();
  const [combo] = await db.getCombos();
  await db.updateProviderConnection(connection.id, { email: "" });
  await db.updateProxyPool("pool", { testStatus: null });
  await db.updateCombo(combo.id, { kind: "" });
  const snapshot = await db.exportDb();
  expect(snapshot.providerConnections[0].email).toBe("");
  expect(snapshot.proxyPools[0].testStatus).toBeNull();
  expect(snapshot.combos[0].kind).toBe("");
  const { payload } = await readConfigBackup(new Blob([JSON.stringify(snapshot)]));
  expect(await db.importDb(payload)).toStrictEqual(snapshot);
});

it("keeps a cleared display name on an inactive metadata fixture", async () => {
  await db.importDb({ ...empty, apiKeys: [{ id: "fixture", key: "fixture-only", isActive: false }] });
  await db.updateApiKey("fixture", { name: "" });
  const snapshot = await db.exportDb();
  expect(snapshot.apiKeys[0].name).toBe("");
  expect(await db.importDb(snapshot)).toStrictEqual(snapshot);
});

it("defaults pool status to unknown only when omitted in an older backup", async () => {
  const restored = await db.importDb({ ...empty, proxyPools: [{ id: "legacy" }] });
  expect(restored.proxyPools[0].testStatus).toBe("unknown");
});

it("does not combine settings from before a restore with rows from after it", async () => {
  const before = await db.exportDb();
  const get = adapter.get.bind(adapter);
  let restore;
  const read = vi.spyOn(adapter, "get").mockImplementationOnce((sql, params) => {
    const row = get(sql, params);
    restore = db.importDb(empty);
    return row;
  });
  try {
    const snapshot = await db.exportDb();
    await restore;
    expect(await db.exportDb()).toEqual(empty);
    expect(snapshot).toEqual(before);
  } finally {
    read.mockRestore();
  }
});

it("returns the committed snapshot for each of two overlapping restores", async () => {
  const first = await db.exportDb();
  const second = { ...empty, modelAliases: { other: "local/next" } };
  const results = await Promise.all([db.importDb(first), db.importDb(second)]);
  expect(results).toEqual([first, second]);
  expect(await db.exportDb()).toEqual(second);
});

it("rolls back all writes and catalog invalidation if reading the restored snapshot fails", async () => {
  const before = await db.exportDb();
  adapter.run("INSERT INTO kv(scope, key, value) VALUES('providerModels', 'node', '[]')");
  const read = vi.spyOn(adapter, "all").mockImplementationOnce(() => { throw new Error("readback failed"); });
  try {
    await expect(db.importDb(empty)).rejects.toThrow("readback failed");
  } finally {
    read.mockRestore();
  }
  expect(await db.exportDb()).toEqual(before);
  expect(adapter.get("SELECT value FROM kv WHERE scope = 'providerModels' AND key = 'node'")?.value).toBe("[]");
});

it("rolls back earlier tables and maps if SQLite rejects the final pricing write", async () => {
  const before = await db.exportDb();
  adapter.exec(`CREATE TEMP TRIGGER reject_price BEFORE INSERT ON kv WHEN NEW.scope = 'pricing'
    BEGIN SELECT RAISE(ABORT, 'price write failed'); END`);
  try {
    await expect(db.importDb({ ...empty, pricing: before.pricing })).rejects.toThrow("price write failed");
  } finally {
    adapter.exec("DROP TRIGGER reject_price");
  }
  expect(await db.exportDb()).toEqual(before);
});
