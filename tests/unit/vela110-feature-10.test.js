import { describe, expect, it } from "vitest";
import { prepareConfigBackup, readConfigBackup } from "@/shared/utils/configBackup.js";

const snapshot = changes => ({
  settings: {}, providerConnections: [], providerNodes: [], proxyPools: [], apiKeys: [],
  combos: [], customModels: [], modelAliases: {}, mitmAlias: {}, pricing: {}, ...changes,
});
const file = value => new Blob([JSON.stringify(value)]);
const connection = { id: "one", provider: "fixture" };
const model = { id: "demo", providerAlias: "local" };
const key = { id: "sample", key: "fixture-only", isActive: false, access: { restricted: false, allow: [] } };

describe("backup validation before preview and restore", () => {
  it("preserves a pre-1.0.4 snapshot without inventing new fields or folding case", async () => {
    const legacy = snapshot({
      providerConnections: [{ ...connection, priority: 0 }, { ...connection, id: "two", priority: null }],
      providerNodes: [{ id: "a", prefix: "local" }, { id: "b", prefix: "Local" }, { id: "c", type: null }],
      proxyPools: [{ id: "pool", testStatus: null }],
      apiKeys: [key],
      customModels: [model, { ...model, type: "embedding" }],
      combos: [{ id: "a", name: "empty", kind: null, models: [] }, { id: "b", name: "group", models: ["empty", "local/demo"] }],
      modelAliases: { one: "local/demo", two: { provider: "local", model: "demo" } },
      mitmAlias: { tool: { demo: "local/demo" } },
      pricing: { local: { demo: { input: 0, output: 0.01, cached: 0, reasoning: 1, cache_creation: 2 } } },
    });
    const { payload, summary } = await readConfigBackup(file(legacy));
    expect(summary.legacyKeys).toBe(true);
    expect(prepareConfigBackup(payload)).toStrictEqual(legacy);
  });

  it("keeps a 1.0.5 snapshot with explicit null limits, a disabled connection and Ruler", async () => {
    const current = snapshot({
      settings: { ruler: { enabled: true, text: "# Fixture\n" } },
      providerConnections: [{ ...connection, name: null, email: null, isActive: false, providerSpecificData: {} }],
      apiKeys: [{ ...key, note: null, limit: null, expiresAt: null }],
    });
    const { payload, summary } = await readConfigBackup(file(current));
    expect(summary.legacyKeys).toBe(false);
    expect(prepareConfigBackup(payload)).toStrictEqual(current);
  });

  it.each([
    ["providerNodes[1].prefix: duplicate", { providerNodes: [
      { id: "a", type: "openai-compatible", prefix: "private" },
      { id: "b", type: "anthropic-compatible", prefix: "private" },
    ] }],
    ["providerNodes[0].prefix", { providerNodes: [{ id: "a", prefix: " " }] }],
    ["providerNodes[0].type", { providerNodes: [{ id: "a", type: [] }] }],
    ["providerConnections[0].priority", { providerConnections: [{ ...connection, priority: "0" }] }],
    ["providerConnections[0].priority", { providerConnections: [{ ...connection, priority: 1.5 }] }],
    ["providerConnections[0].providerSpecificData", { providerConnections: [{ ...connection, providerSpecificData: [] }] }],
    ["providerConnections[0].authType", { providerConnections: [{ ...connection, authType: false }] }],
    ["proxyPools[0].testStatus", { proxyPools: [{ id: "pool", testStatus: {} }] }],
    ["proxyPools[0].strictProxy", { proxyPools: [{ id: "pool", strictProxy: "false" }] }],
    ["apiKeys[0].note", { apiKeys: [{ ...key, note: "private\0note" }] }],
    ["apiKeys[0].expiresAt", { apiKeys: [{ ...key, expiresAt: { toString: null } }] }],
    ["apiKeys[1].key: duplicate", { apiKeys: [key, { ...key, id: "another" }] }],
    ["combos[0].models[1]", { combos: [{ id: "a", name: "private", models: ["ok", {}] }] }],
    ["combos[0].models[0]", { combos: [{ id: "a", name: "private", models: ["  "] }] }],
    ["customModels[1]: duplicate model", { customModels: [model, { ...model, type: "llm" }] }],
    ["customModels[0].type", { customModels: [{ ...model, type: false }] }],
    ["customModels[0].type", { customModels: [{ ...model, type: 0 }] }],
    ["customModels[0].type", { customModels: [{ ...model, type: "" }] }],
    ["modelAliases[0]", { modelAliases: { ["__proto__"]: "private" } }],
    ["mitmAlias[0][0]", { mitmAlias: { private: { private: [] } } }],
    ["pricing[0][0]", { pricing: { private: { private: null } } }],
    ["pricing[0][0]", { pricing: { private: { private: { private: 1 } } } }],
    ["pricing[0][0].input", { pricing: { private: { private: { input: -1 } } } }],
    ["pricing[0][0].output", { pricing: { private: { private: { output: "1" } } } }],
  ])("reports %s without submitted names or values", async (path, changes) => {
    const backup = snapshot(changes);
    expect(() => prepareConfigBackup(backup)).toThrow(`Invalid Vela backup: ${path}`);
    const error = await readConfigBackup(file(backup)).catch(err => err);
    expect(error.message).toContain(`Invalid Vela backup: ${path}`);
    expect(error.message).not.toMatch(/private|fixture-only/);
  });

  it("rejects overflow from valid JSON number syntax", async () => {
    const raw = JSON.stringify(snapshot({ pricing: { demo: { local: { input: "overflow" } } } }));
    await expect(readConfigBackup(new Blob([raw.replace('"overflow"', "1e999")]))).rejects.toThrow("pricing[0][0].input");
  });

  it("never exposes malformed file contents via parser errors", async () => {
    for (const content of ['{"private": private}', new Uint8Array([255])]) {
      await expect(readConfigBackup(new Blob([content]))).rejects.toThrow(/^Invalid Vela backup: expected UTF-8 JSON$/);
    }
  });
});
