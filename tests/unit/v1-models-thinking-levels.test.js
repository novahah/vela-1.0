import { describe, expect, it, vi } from "vitest";
import { getThinkingLevels } from "../../open-sse/providers/thinkingLevels.js";

const db = vi.hoisted(() => ({
  getProviderConnections: vi.fn(),
  getCombos: vi.fn(async () => []),
  getCustomModels: vi.fn(async () => []),
  getModelAliases: vi.fn(async () => ({})),
}));

vi.mock("@/lib/db/repos/connectionsRepo.js", () => ({ readProviderCatalogs: async () => new Map() }));
vi.mock("@/lib/localDb", () => db);
vi.mock("@/lib/disabledModelsDb", () => ({
  getDisabledModels: vi.fn(async () => ({ oc: ["*"] })),
}));

const { buildModelsList } = await import("../../src/app/api/v1/models/route.js");

async function listFor(providerId, modelId) {
  db.getProviderConnections.mockResolvedValue([{
    id: 1,
    provider: providerId,
    isActive: true,
    providerSpecificData: { enabledModels: [modelId] },
  }]);
  const models = await buildModelsList(["llm"]);
  return models.find((m) => m.id === `${providerId}/${modelId}`);
}

describe("/v1/models thinking_levels", () => {
  it("publishes the same levels the dashboard picker uses", async () => {
    const entry = await listFor("gemini", "gemini-3.1-pro-preview");
    expect(entry).toBeDefined();
    expect(entry.thinking_levels).toEqual(getThinkingLevels("gemini", "gemini-3.1-pro-preview"));
    expect(entry.thinking_levels.length).toBeGreaterThan(0);
  });

  it("omits the field for models without reasoning", async () => {
    const entry = await listFor("groq", "llama-3.3-70b-versatile");
    expect(entry).toBeDefined();
    expect(getThinkingLevels("groq", "llama-3.3-70b-versatile")).toBeNull();
    expect(entry).not.toHaveProperty("thinking_levels");
  });
});
