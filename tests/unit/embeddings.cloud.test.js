/**
 * Vela's local route replaces the removed Worker. D1 machine records, legacy
 * machineId URLs and Cloud key-format parsing have no local equivalent. Exercise
 * local header validation, resolved model access and aliases in their place.
 * Keep the real POST handler, model resolver, access checks, core and adapter;
 * all storage, account state and provider I/O are local fixtures.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPTIONS, POST } from "@/app/api/v1/embeddings/route.js";
import { getSettings, getComboByName, validateApiKey } from "@/lib/localDb";
import { getApiKeyByKey } from "@/lib/db/repos/apiKeysRepo.js";
import { getProviderCredentials, clearAccountError, markAccountUnavailable } from "@/sse/services/auth.js";
import { checkAndRefreshToken } from "@/sse/services/tokenRefresh.js";
import { saveRequestUsage } from "@/lib/usageDb.js";
import { handleEmbeddingsCore } from "open-sse/handlers/embeddingsCore.js";

vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(), validateApiKey: vi.fn(), getComboByName: vi.fn(),
  getModelAliases: async () => ({ vectors: MODEL }), getProviderNodes: async () => [],
}));
vi.mock("@/lib/db/repos/apiKeysRepo.js", () => ({ getApiKeyByKey: vi.fn() }));
vi.mock("@/lib/db/repos/combosRepo.js", () => ({ getCombos: async () => [] }));
vi.mock("@/lib/usageDb.js", () => ({ saveRequestUsage: vi.fn() }));
vi.mock("@/sse/utils/logger.js", () => ({
  request: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn(), maskKey: vi.fn(),
}));
// Keep the real local header extraction and validation wrapper, not a parser in the test.
vi.mock("@/lib/network/connectionProxy", () => ({}));
vi.mock("@/sse/services/antigravityQuota.js", () => ({}));
vi.mock("@/sse/services/codexQuotaRecovery.js", () => ({ recoverCodexRateLimitLocks: vi.fn() }));
vi.mock("@/sse/services/claudeQuotaRecovery.js", () => ({ recoverClaudeRateLimitLocks: vi.fn() }));
vi.mock("@/sse/services/auth.js", async (importOriginal) => ({
  ...await importOriginal(),
  getProviderCredentials: vi.fn(), markAccountUnavailable: vi.fn(), clearAccountError: vi.fn(),
}));
vi.mock("@/sse/services/tokenRefresh.js", () => ({
  checkAndRefreshToken: vi.fn(), updateProviderCredentials: vi.fn(),
}));
vi.mock("open-sse/executors/index.js", () => ({ getExecutor: () => ({ noAuth: true }) }));
vi.mock("open-sse/services/tokenRefresh.js", () => ({ refreshWithRetry: vi.fn() }));
vi.mock("open-sse/handlers/embeddingsCore.js", { spy: true });

const PROVIDER = "ollama-local";
const NAME = "nomic-embed-text";
const MODEL = `${PROVIDER}/${NAME}`;
const INPUT = { model: MODEL, input: "hello" };
const CLIENT = "fixture-client";
const HEADERS = { Authorization: `Bearer ${CLIENT}` };
const ACCOUNT = { connectionId: "first", connectionName: "Fixture one" };
const RESULT = {
  object: "list", model: NAME,
  data: [{ object: "embedding", index: 0, embedding: [0.25, 0.75] }],
  usage: { prompt_tokens: 3, total_tokens: 3 },
};
const providerFetch = vi.fn();

function post(body = INPUT, headers = HEADERS) {
  return POST(new Request("http://localhost/v1/embeddings", {
    method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", providerFetch);
  getSettings.mockResolvedValue({ requireApiKey: true });
  validateApiKey.mockImplementation(async (value) => value === CLIENT);
  getApiKeyByKey.mockResolvedValue({ id: "client", name: "Fixture" });
  getProviderCredentials.mockResolvedValueOnce(ACCOUNT).mockResolvedValue(null);
  checkAndRefreshToken.mockImplementation(async (_provider, account) => ({
    ...account, providerSpecificData: { baseUrl: "http://provider.invalid/v1" },
  }));
  markAccountUnavailable.mockResolvedValue({ shouldFallback: false });
  saveRequestUsage.mockResolvedValue(undefined);
  providerFetch.mockImplementation(async () => Response.json(RESULT));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function expectRejected(response, status, message) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(await response.json()).toMatchObject({ error: { message } });
  expect(getProviderCredentials).not.toHaveBeenCalled();
  expect(handleEmbeddingsCore).not.toHaveBeenCalled();
  expect(providerFetch).not.toHaveBeenCalled();
  expect(saveRequestUsage).not.toHaveBeenCalled();
}

describe("local embeddings preflight", () => {
  it("allows POST and OPTIONS without looking up settings or accounts", async () => {
    const response = await OPTIONS();
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe("POST, OPTIONS");
    expect(response.headers.get("Access-Control-Allow-Headers")).toBe("*");
    expect(getSettings).not.toHaveBeenCalled();
    expect(getProviderCredentials).not.toHaveBeenCalled();
  });

  it("has an empty response body", async () => {
    expect(await (await OPTIONS()).text()).toBe("");
  });
});

describe("local embeddings access and aliases", () => {
  it.each([
    ["missing header", {}], ["non-Bearer header", { Authorization: "Token fixture" }],
  ])("rejects a %s when a key is required", async (_label, headers) => {
    await expectRejected(await post(INPUT, headers), 401, "Missing API key");
    expect(validateApiKey).not.toHaveBeenCalled();
  });

  it.each([
    ["Authorization", { Authorization: "Bearer unrecognized" }], ["x-api-key", { "x-api-key": "unrecognized" }],
  ])("rejects an unknown local label from %s", async (_label, headers) => {
    await expectRejected(await post(INPUT, headers), 401, "Invalid API key");
    expect(validateApiKey).toHaveBeenCalledExactlyOnceWith("unrecognized");
    expect(getApiKeyByKey).not.toHaveBeenCalled();
  });

  it.each([["Bearer", HEADERS], ["x-api-key", { "x-api-key": CLIENT }]])("accepts a known %s label", async (_label, headers) => {
    expect((await post(INPUT, headers)).status).toBe(200);
    expect(validateApiKey).toHaveBeenCalledExactlyOnceWith(CLIENT);
    expect(getApiKeyByKey).toHaveBeenCalledExactlyOnceWith(CLIENT);
    expect(providerFetch).toHaveBeenCalledOnce();
  });

  it("attributes local no-key mode to the anonymous caller", async () => {
    getSettings.mockResolvedValue({ requireApiKey: false });
    expect((await post(INPUT, {})).status).toBe(200);
    expect(validateApiKey).not.toHaveBeenCalled();
    expect(getApiKeyByKey).not.toHaveBeenCalled();
    expect(saveRequestUsage).toHaveBeenCalledWith(expect.objectContaining({ apiKey: null }));
  });

  it("routes an allowed alias using its resolved provider and model", async () => {
    getApiKeyByKey.mockResolvedValue({ id: "limited", access: { restricted: true, allow: [MODEL] } });
    expect((await post({ ...INPUT, model: "vectors" })).status).toBe(200);
    expect(getProviderCredentials).toHaveBeenCalledExactlyOnceWith(PROVIDER, new Set(), NAME);
    expect(handleEmbeddingsCore).toHaveBeenCalledWith(expect.objectContaining({ body: INPUT }));
  });

  it("rejects an unlisted alias before account selection", async () => {
    getApiKeyByKey.mockResolvedValue({ id: "limited", access: { restricted: true, allow: [] } });
    await expectRejected(await post({ ...INPUT, model: "vectors" }), 403, 'This API key is not allowed to use model "vectors"');
  });
});

describe("local embeddings body validation", () => {
  it("rejects malformed JSON before consulting settings", async () => {
    await expectRejected(await post("{ bad json"), 400, "Invalid JSON body");
    expect(getSettings).not.toHaveBeenCalled();
  });

  it.each([
    [{ input: "hello" }, "Missing model"],
    [{ model: MODEL }, "Missing required field: input"],
    [{ model: MODEL, input: "" }, "Missing required field: input"],
  ])("rejects invalid body %#", async (body, message) => {
    await expectRejected(await post(body), 400, message);
  });

  it("rejects a combo without a single provider mapping", async () => {
    getComboByName.mockResolvedValueOnce({ name: "combo", models: [MODEL] });
    await expectRejected(await post({ ...INPUT, model: "combo" }), 400, "Invalid model format");
    expect(getComboByName).toHaveBeenCalledWith("combo");
  });
});

describe("local embeddings core and usage", () => {
  it("returns a single vector with CORS and the provider usage", async () => {
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(await response.json()).toEqual(RESULT);
  });

  it("preserves batch order and passes dimensions and encoding through the adapter", async () => {
    const batch = { ...RESULT, data: [...RESULT.data, { object: "embedding", index: 1, embedding: [1, 0] }] };
    providerFetch.mockResolvedValueOnce(Response.json(batch));
    const body = { model: MODEL, input: ["hello", "world"], dimensions: 2, encoding_format: "float" };
    const response = await post(body);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(batch);
    expect(providerFetch).toHaveBeenCalledOnce();
    const [url, init] = providerFetch.mock.calls[0];
    expect(url).toBe("http://provider.invalid/v1/embeddings");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ ...body, model: NAME });
  });

  it("delegates once with refreshed account data and clears errors on success", async () => {
    await post();
    expect(checkAndRefreshToken).toHaveBeenCalledExactlyOnceWith(PROVIDER, ACCOUNT);
    expect(handleEmbeddingsCore).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      body: INPUT, modelInfo: { provider: PROVIDER, model: NAME },
      credentials: await checkAndRefreshToken.mock.results[0].value,
    }));
    expect(clearAccountError).toHaveBeenCalledExactlyOnceWith(ACCOUNT.connectionId, ACCOUNT, NAME);
    expect(markAccountUnavailable).not.toHaveBeenCalled();
  });

  it("normalizes exact input tokens and saves the resolved model and caller once", async () => {
    providerFetch.mockResolvedValueOnce(Response.json({ ...RESULT, usage: { input_tokens: 3, total_tokens: 3 } }));
    expect((await post({ ...INPUT, model: "vectors" })).status).toBe(200);
    expect(saveRequestUsage).toHaveBeenCalledExactlyOnceWith({
      provider: PROVIDER, model: NAME, connectionId: ACCOUNT.connectionId, apiKey: CLIENT,
      endpoint: "/v1/embeddings", status: "success", tokens: { prompt_tokens: 3, completion_tokens: 0, total_tokens: 3 },
    });
  });

  it.each([null, { ...RESULT.usage, estimated: true }, { ...RESULT.usage, total_tokens: 4 }])(
    "returns the embeddings without saving missing or inexact usage %#", async (usage) => {
      const body = { ...RESULT, usage };
      providerFetch.mockResolvedValueOnce(Response.json(body));
      const response = await post();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(body);
      expect(saveRequestUsage).not.toHaveBeenCalled();
    });
});

describe("local embeddings account fallback", () => {
  it.each([["429", 429], [undefined, 503]])("returns the account status (%s) and exact retry delay", async (code, status) => {
    const now = Date.UTC(2026, 0, 1);
    vi.spyOn(Date, "now").mockReturnValue(now);
    getProviderCredentials.mockReset().mockResolvedValue({
      allRateLimited: true, lastErrorCode: code, lastError: "Busy",
      retryAfter: new Date(now + 60000).toISOString(), retryAfterHuman: "retry in 60s",
    });
    const response = await post();
    expect(response.status).toBe(status);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(await response.json()).toEqual({ error: { message: `[${MODEL}] Busy (retry in 60s)` } });
    expect(providerFetch).not.toHaveBeenCalled();
    expect(saveRequestUsage).not.toHaveBeenCalled();
  });

  it("distinguishes missing accounts from exhausted retries", async () => {
    getProviderCredentials.mockReset().mockResolvedValue(null);
    const response = await post();
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toBe(`No credentials for provider: ${PROVIDER}`);
    expect(handleEmbeddingsCore).not.toHaveBeenCalled();
    expect(saveRequestUsage).not.toHaveBeenCalled();
  });

  it("propagates a core validation error without rotating accounts", async () => {
    const response = await post({ ...INPUT, input: 42 });
    expect(response.status).toBe(400);
    const message = "input must be a string or array of strings";
    expect((await response.json()).error.message).toBe(message);
    expect(markAccountUnavailable).toHaveBeenCalledExactlyOnceWith(ACCOUNT.connectionId, 400, message, PROVIDER, NAME);
    expect(getProviderCredentials).toHaveBeenCalledOnce();
    expect(providerFetch).not.toHaveBeenCalled();
    expect(saveRequestUsage).not.toHaveBeenCalled();
  });

  it("keeps the original 429 and message after the last account is exhausted", async () => {
    providerFetch.mockResolvedValueOnce(Response.json({ error: { message: "Busy" } }, { status: 429 }));
    markAccountUnavailable.mockResolvedValue({ shouldFallback: true });
    const response = await post();
    expect(response.status).toBe(429);
    const message = "[429]: Busy";
    expect((await response.json()).error.message).toBe(message);
    expect(markAccountUnavailable).toHaveBeenCalledExactlyOnceWith(ACCOUNT.connectionId, 429, message, PROVIDER, NAME);
    expect(getProviderCredentials).toHaveBeenCalledTimes(2);
    expect(getProviderCredentials).toHaveBeenNthCalledWith(2, PROVIDER, new Set([ACCOUNT.connectionId]), NAME);
    expect(providerFetch).toHaveBeenCalledOnce();
    expect(clearAccountError).not.toHaveBeenCalled();
    expect(saveRequestUsage).not.toHaveBeenCalled();
  });

  it("excludes the limited account and records only the successful retry", async () => {
    const second = { connectionId: "second", connectionName: "Fixture two" };
    getProviderCredentials.mockResolvedValueOnce(second);
    markAccountUnavailable.mockResolvedValue({ shouldFallback: true });
    providerFetch.mockResolvedValueOnce(Response.json({ error: { message: "Busy" } }, { status: 429 }));
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(RESULT);
    expect(providerFetch).toHaveBeenCalledTimes(2);
    expect(getProviderCredentials).toHaveBeenNthCalledWith(2, PROVIDER, new Set([ACCOUNT.connectionId]), NAME);
    expect(clearAccountError).toHaveBeenCalledExactlyOnceWith(second.connectionId, second, NAME);
    expect(saveRequestUsage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ connectionId: second.connectionId }));
  });
});
