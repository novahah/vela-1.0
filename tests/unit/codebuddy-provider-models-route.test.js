import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ connection: null, catalogs: new Map() }));
vi.mock("@/lib/db/repos/connectionsRepo.js", () => ({
  getProviderConnections: async ({ provider }) => provider === db.connection.provider ? [db.connection] : [],
  readProviderCatalogs: async () => db.catalogs,
  saveProviderCatalog: async (conn, entry) => {
    db.catalogs.set(conn.provider, structuredClone(entry));
    return true;
  },
}));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: async () => ({}) }));
vi.mock("@/models", () => ({
  getProviderConnectionById: async (id) => (id === db.connection?.id ? db.connection : null),
}));

const { GET, POST } = await import("../../src/app/api/providers/[id]/models/route.js");
const { clearCodeBuddyModelCache } = await import("../../open-sse/services/codebuddyModels.js");
const { setProviderCapsSource } = await import("../../open-sse/providers/capabilities.js");
const { setProviderThinkingLevelsSource } = await import("../../open-sse/providers/thinkingLevels.js");


const liveModels = [{
  id: "minimax-m4",
  name: "MiniMax-M4",
  maxInputTokens: 1200000,
  maxOutputTokens: 222000,
  supportsImages: true,
  supportsReasoning: true,
  supportsToolCall: true,
  onlyReasoning: true,
  reasoning: { canDisableThinking: false, supportedEfforts: ["low", "high"] },
}];

beforeEach(() => {
  clearCodeBuddyModelCache();
  db.catalogs.clear();
  db.connection = {
    id: "cb-conn-1",
    provider: "codebuddy-cn",
    isActive: true,
    accessToken: "token-1",
    providerSpecificData: {},
  };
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

async function list(handler) {
  const { id } = db.connection;
  const req = new Request(`http://localhost/api/providers/${id}/models`, {
    method: handler === POST ? "POST" : "GET",
  });
  return handler(req, { params: Promise.resolve({ id }) });
}

describe("CodeBuddy dashboard live catalog", () => {
  it("serves the live catalog through the provider-models route with caps and levels", async () => {
    const res = await list(GET);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.syncedAt).toEqual(expect.any(Number));
    expect(db.catalogs.get("codebuddy-cn").metadata[0].caps.maxOutput).toBe(222000);
    expect(await (await list(GET)).json()).toEqual(data);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const model = data.models.find((entry) => entry.id === "minimax-m4");
    expect(model).toMatchObject({
      id: "minimax-m4",
      name: "MiniMax-M4",
      contextLength: 1200000,
      isVL: true,
      isReasoning: true,
      thinking_levels: ["low", "high"],
    });
  });

  it("returns an empty list with a warning on upstream failure so callers keep static rows", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 503 })));
    const res = await list(POST);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.models).toEqual([]);
    expect(data.warning).toMatch(/CodeBuddy returned no models/i);
  });

  it.each([
    ["codebuddy-cn", "https://copilot.tencent.com/v3/config"],
    ["codebuddy-intl", "https://www.codebuddy.ai/v3/config"],
  ])("refreshes %s from its own catalog and reuses the saved rows", async (provider, url) => {
    db.connection.provider = provider;
    const refreshed = await (await list(POST)).json();
    expect(global.fetch).toHaveBeenCalledWith(url, expect.any(Object));
    expect(refreshed).toMatchObject({ provider, syncedAt: expect.any(Number) });
    expect(refreshed.models.map(({ id }) => id)).toContain("minimax-m4");
    expect(await (await list(GET)).json()).toEqual(refreshed);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
