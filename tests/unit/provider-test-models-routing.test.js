import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProviderConnectionById: vi.fn(),
  getApiKeys: vi.fn(),
  getConsistentMachineId: vi.fn(),
}));

vi.mock("@/lib/localDb", () => ({
  getProviderConnectionById: mocks.getProviderConnectionById,
  getApiKeys: mocks.getApiKeys,
}));

vi.mock("@/shared/utils/machineId", () => ({
  getConsistentMachineId: mocks.getConsistentMachineId,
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

const originalFetch = global.fetch;

describe("provider test-models route kind routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getProviderConnectionById.mockResolvedValue({
      id: "conn-hf",
      provider: "huggingface",
    });
    mocks.getApiKeys.mockResolvedValue([{ key: "sk-internal", isActive: true }]);
    mocks.getConsistentMachineId.mockResolvedValue("cli-token");
    global.fetch = vi.fn((url) => {
      if (String(url).includes("/api/v1/images/generations")) {
        return Promise.resolve(new Response(JSON.stringify({
          created: 1,
          data: [{ b64_json: "abc" }],
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }));
      }
      return Promise.resolve(new Response(JSON.stringify({
        choices: [{ message: { role: "assistant", content: "ok" } }],
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("routes huggingface image models to /api/v1/images/generations", async () => {
    const { POST } = await import("../../src/app/api/providers/[id]/test-models/route.js");

    const req = new Request("http://localhost/api/providers/conn-hf/test-models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });

    const res = await POST(req, { params: Promise.resolve({ id: "conn-hf" }) });
    const body = await res.json();

    expect(body.provider).toBe("huggingface");
    expect(body.results.some((r) => r.modelId === "black-forest-labs/FLUX.1-schnell" && r.ok)).toBe(true);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/images/generations"),
      expect.objectContaining({
        method: "POST",
      })
    );
  });
});

describe("saved website API aliases", () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(["cw", "cgw"])("sends the configured %s prefix rather than an internal UUID", async prefix => {
    const { POST } = await import("../../src/app/api/providers/[id]/test-models/route.js");
    mocks.getProviderConnectionById.mockResolvedValue({ provider: "openai-compatible-chat-a", providerSpecificData: { prefix } });
    mocks.getApiKeys.mockResolvedValue([{ key: "fixture", isActive: true }]);
    const requests = [];
    vi.stubGlobal("fetch", vi.fn(async (url, options) => {
      if (String(url).endsWith("/models")) return Response.json({ models: [{ id: "demo" }] });
      requests.push(JSON.parse(options.body).model);
      return Response.json({ choices: [{ message: { role: "assistant", content: "ok" } }] });
    }));
    const res = await POST(null, { params: { id: "fixture" } });
    expect(res.status).toBe(200);
    expect(requests).toEqual([`${prefix}/demo`]);
  });
  it("does not probe an inactive connection", async () => {
    const { POST } = await import("../../src/app/api/providers/[id]/test-models/route.js");
    mocks.getProviderConnectionById.mockResolvedValue({ provider: "openai-compatible-chat-a", isActive: false });
    vi.stubGlobal("fetch", vi.fn());
    expect((await POST(null, { params: { id: "fixture" } })).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });
});
