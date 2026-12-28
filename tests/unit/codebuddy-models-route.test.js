import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  getCustomModels: vi.fn(async () => []),
  readProviderCatalogs: vi.fn(),
  getProviderConnections: vi.fn(async () => []),
  getCombos: vi.fn(async () => []),
  getModelAliases: vi.fn(async () => ({})),
}));

vi.mock("@/lib/db/repos/connectionsRepo.js", () => ({ readProviderCatalogs: db.readProviderCatalogs }));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: async () => ({}) }));
vi.mock("@/lib/localDb", () => db);
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: async () => ({ oc: ["*"] }) }));

const { discoverConnectionModels } = await import("@/lib/modelCatalog/discovery.js");
const { buildModelsList } = await import("../../src/app/api/v1/models/route.js");
const { clearCodeBuddyModelCache } = await import("../../open-sse/services/codebuddyModels.js");
const { setProviderCapsSource } = await import("../../open-sse/providers/capabilities.js");
const { setProviderThinkingLevelsSource } = await import("../../open-sse/providers/thinkingLevels.js");

const liveModels = [
  {
    id: "minimax-m4",
    name: "MiniMax-M4",
    maxInputTokens: 1200000,
    maxOutputTokens: 222000,
    supportsImages: true,
    supportsReasoning: true,
    supportsToolCall: true,
    onlyReasoning: true,
    reasoning: { canDisableThinking: false, supportedEfforts: ["low", "high"] },
  },
  {
    id: "future-model",
    name: "Future Model",
    maxInputTokens: 777000,
    maxOutputTokens: 33000,
    supportsImages: true,
    supportsReasoning: true,
    supportsToolCall: true,
    reasoning: { canDisableThinking: true, supportedEfforts: ["low", "max"] },
  },
  {
    id: "glm-5.0",
    name: "GLM-5.0",
    maxInputTokens: 200000,
    maxOutputTokens: 48000,
    supportsToolCall: true,
    supportsReasoning: true,
  },
];

describe("CodeBuddy saved catalog in /v1/models", () => {
  beforeEach(() => {
    clearCodeBuddyModelCache();
    db.getProviderConnections.mockResolvedValue([{
      id: "conn-1",
      provider: "codebuddy-cn",
      isActive: true,
      accessToken: "token-1",
      providerSpecificData: {},
    }]);
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: { models: liveModels } }),
    })));
  });

  afterEach(() => {
    clearCodeBuddyModelCache();
    setProviderCapsSource(null);
    setProviderThinkingLevelsSource(null);
    vi.unstubAllGlobals();
  });

  it("preserves live limits and thinking levels for saved targets without listing plan defaults", async () => {
    const [conn] = await db.getProviderConnections();
    const catalog = await discoverConnectionModels(conn);
    const ids = catalog.models.map(({ id }) => id);
    expect(ids).toContain("minimax-m3");
    expect(ids).not.toContain("glm-5.0");
    db.readProviderCatalogs.mockResolvedValue(new Map([[conn.provider, catalog]]));
    expect(await buildModelsList(["llm"])).toEqual([]);
    db.getModelAliases.mockResolvedValueOnce({ current: "cbcn/minimax-m4", preview: "cbcn/future-model" });
    const models = await buildModelsList(["llm"]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const minimax = models.find((model) => model.id === "cbcn/minimax-m4");

    expect(minimax).toMatchObject({
      context_length: 1200000,
      max_completion_tokens: 222000,
      capabilities: {
        vision: true,
        reasoning: true,
        thinkingFormat: "openai",
        thinkingCanDisable: false,
        contextWindow: 1200000,
        maxOutput: 222000,
      },
      thinking_levels: ["low", "high"],
    });

    const future = models.find((model) => model.id === "cbcn/future-model");
    expect(future).toMatchObject({
      context_length: 777000,
      max_completion_tokens: 33000,
      thinking_levels: ["low", "max"],
    });
    expect(models.find(({ id }) => id === "current")).toEqual({ ...minimax, id: "current" });
    expect(models.find(({ id }) => id === "preview")).toEqual({ ...future, id: "preview" });
    expect(models).toHaveLength(4);
  });
});
