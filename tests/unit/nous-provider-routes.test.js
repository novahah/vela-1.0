import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  NOUS_MODELS_URL,
  NOUS_CHAT_COMPLETIONS_URL,
  NOUS_VALIDATION_MODEL,
} from "../../open-sse/services/nous.js";
import { parseModel } from "../../open-sse/services/model.js";

const mocks = vi.hoisted(() => ({
  catalogs: new Map(),
  connection: { id: "nous-connection", provider: "nous", isActive: true, apiKey: "portal-key" },
  getProviderConnectionById: vi.fn(),
  getProviderConnectionByIdFromModels: vi.fn(),
  updateProviderConnection: vi.fn(),
  resolveConnectionProxyConfig: vi.fn(),
  testProxyUrl: vi.fn(),
}));

vi.mock("next/server", () => ({
  NextResponse: {
    json(body, init = {}) {
      return new Response(JSON.stringify(body), {
        status: init.status || 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  },
}));

vi.mock("@/models", () => ({
  getProviderNodeById: vi.fn(),
  getProviderConnectionById: mocks.getProviderConnectionByIdFromModels,
}));

vi.mock("@/lib/db/repos/connectionsRepo.js", () => ({
  getProviderConnections: async ({ provider }) => provider === "nous" ? [mocks.connection] : [],
  readProviderCatalogs: async () => mocks.catalogs,
  saveProviderCatalog: async (conn, entry) => {
    mocks.catalogs.set(conn.provider, structuredClone(entry));
    return true;
  },
}));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: async () => ({ oc: ["*"] }) }));
vi.mock("@/lib/localDb", () => ({
  getProviderConnections: async () => [mocks.connection],
  getModelAliases: async () => ({}),
  getCustomModels: async () => [],
  getCombos: async () => [],
  getProviderConnectionById: mocks.getProviderConnectionById,
  updateProviderConnection: mocks.updateProviderConnection,
}));

vi.mock("@/lib/network/connectionProxy", () => ({
  resolveConnectionProxyConfig: mocks.resolveConnectionProxyConfig,
}));

vi.mock("@/lib/network/proxyTest", () => ({
  testProxyUrl: mocks.testProxyUrl,
}));

const originalFetch = global.fetch;
const { POST: validateProvider } = await import("../../src/app/api/providers/validate/route.js");
const { testSingleConnection } = await import("../../src/app/api/providers/[id]/test/testUtils.js");
const { buildModelsList } = await import("@/app/api/v1/models/route.js");
const { GET: listProviderModels, POST: refreshModels } = await import("../../src/app/api/providers/[id]/models/route.js");

const makeResponse = (status) => new Response(JSON.stringify({ status }), {
  status,
  headers: { "Content-Type": "application/json" },
});

const makeValidationRequest = () => new Request("http://localhost/api/providers/validate", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ provider: "nous", apiKey: "portal-key" }),
});

describe("Nous route wiring (API key + OAuth)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.catalogs.clear();
    delete mocks.connection.providerSpecificData;
    global.fetch = vi.fn();
    mocks.resolveConnectionProxyConfig.mockResolvedValue({});
    mocks.testProxyUrl.mockResolvedValue({ ok: true });
    mocks.updateProviderConnection.mockResolvedValue(undefined);
    mocks.getProviderConnectionById.mockResolvedValue({
      id: "nous-connection",
      provider: "nous",
      authType: "apikey",
      apiKey: "portal-key",
      providerSpecificData: {},
    });
    mocks.getProviderConnectionByIdFromModels.mockResolvedValue({
      id: "nous-connection",
      provider: "nous",
      authType: "apikey",
      apiKey: "portal-key",
      providerSpecificData: {},
    });
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("validates a new key through chat rather than the public models endpoint", async () => {
    global.fetch.mockResolvedValue(makeResponse(200));

    const response = await validateProvider(makeValidationRequest());
    const payload = await response.json();

    expect(payload).toEqual({ valid: true, error: null });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(NOUS_CHAT_COMPLETIONS_URL);
    expect(options).toMatchObject({
      method: "POST",
      headers: {
        Authorization: "Bearer portal-key",
        "Content-Type": "application/json",
      },
    });
    expect(JSON.parse(options.body)).toMatchObject({
      model: NOUS_VALIDATION_MODEL,
      max_tokens: 1,
      stream: false,
    });
  });

  it("distinguishes rejected keys from inconclusive non-success responses", async () => {
    global.fetch.mockResolvedValueOnce(makeResponse(401));
    const rejected = await validateProvider(makeValidationRequest());
    expect(await rejected.json()).toEqual({
      valid: false,
      error: "Invalid or inactive API key",
    });

    global.fetch.mockResolvedValueOnce(makeResponse(402));
    const paymentRequired = await validateProvider(makeValidationRequest());
    expect(await paymentRequired.json()).toEqual({
      valid: false,
      error: "Unable to verify API key (Nous returned 402)",
    });
  });

  it("uses the same authenticated probe for saved API-key connection tests", async () => {
    global.fetch.mockResolvedValue(makeResponse(200));

    const result = await testSingleConnection("nous-connection");

    expect(result.valid).toBe(true);
    expect(global.fetch).toHaveBeenCalledWith(
      NOUS_CHAT_COMPLETIONS_URL,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer portal-key" }),
      }),
    );
    expect(mocks.updateProviderConnection).toHaveBeenCalledWith(
      "nous-connection",
      expect.objectContaining({ testStatus: "active", lastError: null }),
    );
  });

  it("uses minted apiKey when testing saved OAuth connections", async () => {
    mocks.getProviderConnectionById.mockResolvedValueOnce({
      id: "nous-oauth-conn",
      provider: "nous",
      authType: "oauth",
      accessToken: "oauth-access-token",
      apiKey: "minted-agent-key",
      refreshToken: "oauth-refresh-token",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      providerSpecificData: {},
    });
    global.fetch.mockResolvedValue(makeResponse(200));

    const result = await testSingleConnection("nous-oauth-conn");

    expect(result.valid).toBe(true);
    expect(global.fetch).toHaveBeenCalledWith(
      NOUS_CHAT_COMPLETIONS_URL,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer minted-agent-key" }),
      }),
    );
  });

  it("lists authenticated text models and filters non-chat catalogue entries", async () => {
    global.fetch.mockResolvedValue(new Response(JSON.stringify({
      data: [
        {
          id: "poolside/laguna-s-2.1:free",
          name: "Poolside Laguna S 2.1 (Free)",
          context_length: 262144,
          architecture: { output_modalities: ["text"] },
        },
        {
          id: "vendor/embedding-model",
          architecture: { output_modalities: ["embeddings"] },
        },
      ],
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));

    const response = await listProviderModels(
      new Request("http://localhost/api/providers/nous-connection/models"),
      { params: Promise.resolve({ id: "nous-connection" }) },
    );
    const payload = await response.json();

    expect(global.fetch).toHaveBeenCalledWith(NOUS_MODELS_URL, expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer portal-key" }),
    }));
    expect(payload).toMatchObject({
      syncedAt: expect.any(Number),
      provider: "nous",
      connectionId: "nous-connection",
      models: [{
        id: "nous/poolside/laguna-s-2.1:free",
        name: "Poolside Laguna S 2.1 (Free)",
        contextLength: 262144,
        upstreamModelId: "poolside/laguna-s-2.1:free",
      }],
    });
    expect(parseModel(payload.models[0].id)).toMatchObject({
      provider: "nous",
      model: "poolside/laguna-s-2.1:free",
    });
  });

  it("keeps pricing evidence when selecting saved Nous models for free discovery", async () => {
    global.fetch.mockResolvedValueOnce(Response.json({ data: [
      { id: "vendor/zero", pricing: { prompt: "0.00", completion: 0, extra: "not-catalog-data" } },
      { id: "vendor/malformed:free", pricing: { request: { invalid: true } } },
      { id: "vendor/missing", pricing: { prompt: "0" } },
      { id: "vendor/paid:free", pricing: { prompt: "0", completion: "0", request: "0.01" } },
      { id: "vendor/flag:free", isFree: false },
      { id: "vendor/paid-tier:free", tier: "paid" },
      { id: "vendor/free-tier", tier: "free" },
      { id: "vendor/normal:free" },
    ] }));
    const res = await refreshModels(new Request("http://localhost/api/providers/nous-connection/models", {
      method: "POST",
    }), { params: Promise.resolve({ id: mocks.connection.id }) });
    expect(res.status).toBe(200);
    const { models } = await res.json();
    expect(models).toHaveLength(8);
    expect(models[0].pricing).toEqual({ prompt: "0.00", completion: 0 });
    expect(mocks.catalogs.get("nous").models[0].id).toBe("vendor/zero");
    const gateway = await buildModelsList(["llm"]);
    expect(gateway.map(({ id }) => id)).toEqual([
      "nous/vendor/zero", "nous/vendor/free-tier", "nous/vendor/normal:free",
    ]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("uses saved limits for explicitly enabled IDs without fetching or expanding the selection", async () => {
    mocks.catalogs.set("nous", { models: [
      { id: "vendor/selected:free", contextLength: 333000, maxOutputTokens: 7777, isVL: true },
      { id: "vendor/other:free", contextLength: 4096 },
      { id: "vendor/encoder:free", kind: "embedding" },
    ] });
    mocks.connection.providerSpecificData = { enabledModels: ["nous/vendor/selected:free", "vendor/encoder:free"] };
    const models = await buildModelsList(["llm"]);
    expect(models).toMatchObject([{
      id: "nous/vendor/selected:free", context_length: 333000, max_completion_tokens: 7777,
      capabilities: { vision: true, contextWindow: 333000, maxOutput: 7777 },
    }]);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
