// Legacy lowdb is no longer shipped. Compare whole-file JSON operations, not
// lowdb internals. Timings are diagnostic; the assertions check the actual data.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const N_ITEMS = 500;
const N_QUERIES = 200;
const connections = Array.from({ length: N_ITEMS }, (_, i) => ({
  provider: `bench-p${i % 5}`, authType: "apikey", name: `name-${i}`,
}));
let dir, db, file;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-bench-"));
  file = path.join(dir, "baseline.json");
  vi.stubEnv("DATA_DIR", dir);
  vi.stubGlobal("_dbAdapter", undefined);
  vi.stubGlobal("_recentRing", undefined);
  vi.resetModules();
  db = await import("@/lib/db/index.js");
  await db.initDb();
});

afterEach(() => {
  globalThis._dbAdapter?.instance?.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function readJson() {
  return JSON.parse(await fs.promises.readFile(file, "utf8"));
}

async function writeJson(rows) {
  await fs.promises.writeFile(file, JSON.stringify(rows));
}

async function appendEach(rows) {
  const saved = [];
  for (const row of rows) {
    saved.push(row);
    await writeJson(saved);
  }
}

// Repeating writes for warm-up would turn measured inserts into updates.
async function bench(label, task) {
  const start = performance.now();
  const result = await task();
  console.log(`${label}: ${(performance.now() - start).toFixed(2)}ms`);
  return result;
}

async function insertConnections() {
  const created = [];
  for (const conn of connections) created.push(await db.createProviderConnection(conn));
  return created;
}

function usageRows() {
  const now = Date.now();
  return Array.from({ length: N_ITEMS }, (_, i) => ({
    timestamp: new Date(now - i * 1000).toISOString(), provider: "openai",
    model: `m-${i % 10}`, connectionId: `c-${i % 5}`,
    tokens: { prompt_tokens: 100 + i, completion_tokens: 50 + i },
    endpoint: "/v1/chat/completions", status: "ok",
  }));
}

async function insertUsage(rows) {
  // saveRequestUsage adds cost to its argument; keep the expected data independent.
  for (const row of rows) await db.saveRequestUsage({ ...row });
}

async function repeat(count, query) {
  const results = [];
  for (let i = 0; i < count; i++) results.push(await query(i));
  return results;
}

describe("DB benchmark — SQLite vs whole-file JSON", () => {
  it(`INSERT ${N_ITEMS} provider connections`, async () => {
    const created = await bench("SQLite createProviderConnection", insertConnections);
    await bench("JSON append + rewrite", () => appendEach(created));
    const saved = await readJson();
    expect(new Set(saved.map((c) => c.id)).size).toBe(N_ITEMS);
    expect(saved.map(({ provider, authType, name }) => ({ provider, authType, name }))).toEqual(connections);
    const stored = await db.getProviderConnections();
    expect(stored).toHaveLength(N_ITEMS);
    const byId = new Map(stored.map((c) => [c.id, c]));
    for (const row of saved) expect(byId.get(row.id)).toMatchObject(row);
  }, 60000);

  it(`READ ${N_QUERIES} filtered queries`, async () => {
    await writeJson(await insertConnections());
    const provider = (i) => `bench-p${i % 5}`;
    const actual = await bench("SQLite getProviderConnections(filter)", () =>
      repeat(N_QUERIES, async (i) => (await db.getProviderConnections({ provider: provider(i) })).map((c) => c.id)));
    const expected = await bench("JSON read + filter", () =>
      repeat(N_QUERIES, async (i) => (await readJson()).filter((c) => c.provider === provider(i)).map((c) => c.id)));
    expect(expected.every((group) => group.length === N_ITEMS / 5)).toBe(true);
    expect(actual).toEqual(expected);
  }, 60000);

  it(`READ ${N_QUERIES} by id (point lookup)`, async () => {
    const rows = await insertConnections();
    await writeJson(rows);
    const actual = await bench("SQLite getProviderConnectionById", () =>
      repeat(N_QUERIES, (i) => db.getProviderConnectionById(rows[i].id)));
    const expected = await bench("JSON read + find by id", () =>
      repeat(N_QUERIES, async (i) => (await readJson()).find((c) => c.id === rows[i].id)));
    expect(expected).toEqual(rows.slice(0, N_QUERIES));
    expect(actual).toMatchObject(expected);
  }, 60000);

  it(`saveRequestUsage ${N_ITEMS} entries`, async () => {
    const rows = usageRows();
    await bench("SQLite saveRequestUsage", () => insertUsage(rows));
    await bench("JSON append history + rewrite", () => appendEach(rows));
    const expected = await readJson();
    expect(expected).toEqual(rows);
    expect(await db.getUsageHistory()).toEqual(expected.map((row) => ({ ...row, cost: 0, apiKeyMasked: null })));
  }, 120000);

  it("getUsageStats(24h) repeat 50x", async () => {
    const rows = usageRows();
    // A stale record makes an accidentally unbounded aggregate fail.
    rows.push({ ...rows[0], timestamp: new Date(Date.now() - 48 * 3600000).toISOString() });
    await insertUsage(rows);
    await writeJson(rows);
    const actual = await bench("SQLite getUsageStats(24h)", () =>
      repeat(50, async () => (await db.getUsageStats("24h")).byProvider));
    const expected = await bench("JSON read + aggregate", () => repeat(50, async () => {
      const cutoff = Date.now() - 86400000;
      const byProvider = {};
      for (const row of await readJson()) {
        if (Date.parse(row.timestamp) < cutoff) continue;
        const totals = byProvider[row.provider] ??= { requests: 0, promptTokens: 0, completionTokens: 0 };
        totals.requests++;
        totals.promptTokens += row.tokens.prompt_tokens;
        totals.completionTokens += row.tokens.completion_tokens;
      }
      return byProvider;
    }));
    expect(expected[0].openai.requests).toBe(N_ITEMS);
    expect(actual).toMatchObject(expected);
  }, 60000);
});
