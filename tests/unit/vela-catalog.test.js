import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isVelaProvider, isVelaModel, velaCatalogModels } from "@/shared/constants/velaCatalog";
import { AI_PROVIDERS, WEB_COOKIE_PROVIDERS } from "@/shared/constants/providers";
import { buildModelGroups } from "@/shared/utils/selectableModels";

const db = vi.hoisted(() => ({
  getProviderConnections: vi.fn(),
  getCombos: vi.fn(async () => []),
  getCustomModels: vi.fn(async () => []),
  getModelAliases: vi.fn(async () => ({})),
}));
const readCatalogs = vi.hoisted(() => vi.fn(async () => new Map()));
vi.mock("@/lib/db/repos/connectionsRepo.js", () => ({ readProviderCatalogs: readCatalogs }));
vi.mock("@/lib/localDb", () => db);
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: async () => ({ oc: ["*"] }) }));
const { buildModelsList } = await import("@/app/api/v1/models/route.js");

beforeEach(() => vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected external request"))));
afterEach(() => {
  const fetch = globalThis.fetch;
  vi.unstubAllGlobals();
  expect(fetch).not.toHaveBeenCalled();
});

describe("Vela catalogue", () => {
  it("accepts canonical free, quota-limited and local IDs, not aliases, paid or cookie providers", () => {
    for (const id of ["opencode", "kiro", "gemini-cli", "antigravity", "github", "kilocode", "cline",
      "gemini", "nvidia", "ollama", "ollama-local", "openrouter", "cloudflare-ai", "nous", "groq"]) {
      expect(AI_PROVIDERS[id]?.id).toBe(id);
      expect(isVelaProvider(id)).toBe(true);
    }
    for (const id of ["oc", "kc", "openai", "anthropic", "tokenharbor", "opencode-go", "vertex", "qoder-cn",
      "openai-compatible-custom", "unknown", ...Object.keys(WEB_COOKIE_PROVIDERS)]) {
      expect(isVelaProvider(id)).toBe(false);
    }
  });

  it("requires explicit free markers on mixed catalogues and rejects contradictory prices", () => {
    const models = Object.freeze([
      { id: "vendor/foo:free" }, { id: "openrouter/free" }, { id: "vendor/foo" },
      { id: "zero", pricing: { prompt: "0.00", completion: 0 } }, { id: "flag", isFree: true },
      { id: "vendor/paid:free", pricing: { prompt: "0", completion: "0.1" } },
      { id: "bad", pricing: { prompt: null, completion: "" } }, { id: "missing", pricing: { prompt: 0 } },
    ]);
    expect(velaCatalogModels("openrouter", models).map((m) => m.id)).toEqual(["vendor/foo:free", "openrouter/free", "zero", "flag"]);
    expect(isVelaModel("cline", { id: "cline-free/example" })).toBe(true);
    expect(isVelaModel("cline", { id: "cline-pass/example" })).toBe(false);
    expect(isVelaModel("kilo-gateway", { id: "kilo-auto/free" })).toBe(true);
    expect(isVelaModel("nous", { id: "vendor/paid" })).toBe(false);
    expect(isVelaModel("kilocode", { id: "vendor/paid", isFree: false })).toBe(false);
  });

  it("keeps custom targets in the picker without advertising paid defaults", () => {
    const groups = buildModelGroups({
      connections: ["openrouter", "openai", "ollama", "openai-compatible-work"].map((provider) => ({ provider })),
      liveModels: { openrouter: [{ id: "vendor/a:free" }, { id: "vendor/b" }] },
      customModels: [{ providerAlias: "openrouter", id: "manual" }, { providerAlias: "openai-compatible-work", id: "mine" }],
    });
    expect(groups.openrouter.models.map((m) => m.id)).toEqual(["manual", "vendor/a:free"]);
    expect(groups.openai).toBeUndefined();
    expect(groups.ollama.models.length).toBeGreaterThan(0);
    expect(groups["openai-compatible-work"].models[0].id).toBe("mine");
  });

  it("keeps local Ollama models in their typed picker", () => {
    const groups = buildModelGroups({
      connections: [{ provider: "ollama-local" }],
      kindFilter: "tts",
    });
    expect(groups["ollama-local"].models.length).toBeGreaterThan(0);
  });

  it("filters the offline static fallback and preserves registered targets", async () => {
    db.getProviderConnections.mockResolvedValueOnce([]);
    db.getCustomModels.mockResolvedValueOnce([{ providerAlias: "other", id: "mine" }]);
    const ids = (await buildModelsList(["llm"])).map((m) => m.id);
    expect(ids).toContain("other/mine");
    expect(ids.some((id) => id.startsWith("gemini/"))).toBe(true);
    expect(ids.some((id) => /^(openai|cl|kc|oc)\//.test(id))).toBe(false);
  });

  it("applies the same policy to saved catalogues and enabled IDs without changing settings", async () => {
    const connections = [
      { provider: "openrouter" }, { provider: "openai" }, { provider: "clinepass" },
      { provider: "kilocode", providerSpecificData: { enabledModels: ["kc/zero", "paid"] } },
      { provider: "openai-compatible-work", providerSpecificData: { prefix: "work", enabledModels: ["mine"] } },
    ];
    const original = structuredClone(connections);
    db.getProviderConnections.mockResolvedValueOnce(connections);
    db.getCombos.mockResolvedValueOnce([{ name: "combo", models: ["work/mine"] }]);
    db.getCustomModels.mockResolvedValueOnce([{ providerAlias: "openrouter", id: "manual" }]);
    db.getModelAliases.mockResolvedValueOnce({ saved: "openrouter/alias-target" });
    readCatalogs.mockResolvedValueOnce(new Map([
      ["openrouter", { models: [{ id: "vendor/a:free" }, { id: "vendor/b" }, { id: "openrouter/free" }] }],
      ["kilocode", { models: [{ id: "zero", isFree: true }, { id: "paid" }] }],
    ]));
    const ids = (await buildModelsList(["llm"])).map((m) => m.id);
    expect(ids).toEqual(expect.arrayContaining(["combo", "openrouter/vendor/a:free", "openrouter/openrouter/free",
      "openrouter/manual", "openrouter/alias-target", "kc/zero", "work/mine"]));
    expect(ids).not.toContain("openrouter/vendor/b");
    expect(ids).not.toContain("kc/paid");
    expect(ids.some((id) => id.startsWith("openai/"))).toBe(false);
    expect(connections).toEqual(original);
  });
});
