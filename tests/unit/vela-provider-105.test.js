import { describe, expect, it, vi } from "vitest";
import { compatibleEndpoint, claudeCodeBaseUrl } from "open-sse/utils/compatibleEndpoint.js";
import { catalogRows, probeProvider } from "@/lib/providerProbe.js";
import { DefaultExecutor } from "open-sse/executors/default.js";
import { BaseExecutor } from "open-sse/executors/base.js";
import { buildCards } from "@/app/(dashboard)/dashboard/providers/catalogView.js";
import { AI_PROVIDERS } from "@/shared/constants/providers.js";

const baseUrl = "https://example.invalid/proxy/v1";
const apiKey = "fixture";
const sendOnce = data => vi.fn().mockResolvedValueOnce(Response.json(data));
describe("Vela 1.0.5 provider interoperability", () => {
  it.each(["", "/", "/v1/", "/v1/messages", "/v1/v1/messages/"])("Claude Code appends one API version after %s", suffix => {
    expect(claudeCodeBaseUrl("https://example.invalid/local" + suffix)).toBe("https://example.invalid/local");
  });
  it.each([
    ["anthropic-compatible-a", "messages", "messages"],
    ["openai-compatible-chat-a", "chat/completions", "chat/completions"],
    ["openai-compatible-responses-a", "responses", "responses"],
    ["openai-compatible-chat-a", "responses", "chat/completions"],
  ])("routes %s once from the full endpoint (%s)", (provider, from, to) => {
    const endpoint = `${baseUrl}/${from}/?api-version=fixture`;
    for (const executor of [new BaseExecutor(provider, {}), new DefaultExecutor(provider)]) {
      expect(executor.buildUrl("m", false, 0, { providerSpecificData: { baseUrl: endpoint } })).toBe(`${baseUrl}/${to}?api-version=fixture`);
    }
    expect(compatibleEndpoint(endpoint, "models")).toBe(`${baseUrl}/models?api-version=fixture`);
  });
  it.each([
    ["anthropic-compatible", null, "messages", { content: [{ type: "text", text: "ok" }] }],
    ["openai-compatible", "responses", "responses", { output: [{ type: "message" }] }],
    ["openai-compatible", "chat", "chat/completions", { choices: [{ message: {} }] }],
  ])("tests %s (%s) using its actual wire format", async (type, apiType, route, output) => {
    const send = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(Response.json(output));
    const r = await probeProvider({ type, apiType, apiKey, baseUrl, modelId: "demo" }, send);
    expect(r).toMatchObject({ valid: true, method: route });
    expect(send.mock.calls[0][0]).toBe(`${baseUrl}/models`);
    const [url, options] = send.mock.calls[1];
    expect(url).toBe(`${baseUrl}/${route}`);
    expect(JSON.parse(options.body)).toMatchObject(apiType === "responses" ? { input: "ping" } : { messages: [{ role: "user" }] });
  });
  it.each([401, 402, 403, 429, 500, 503, 529])("does not retry or mislabel HTTP %s as success", async status => {
    const send = vi.fn().mockResolvedValue(new Response(null, { status }));
    const r = await probeProvider({ apiKey, baseUrl, modelId: "m" }, send);
    expect(r).toMatchObject({ valid: false, statusCode: status });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("finds the Infinite sidecar under OpenCode Free without publishing paid plans", () => {
    const cards = buildCards(AI_PROVIDERS, [], []);
    for (const value of ["opencode inf", "opencode infinite", "open code inf", "oc inf"]) {
      expect(cards.filter(card => card.search.includes(value)).map(card => card.info.id)).toEqual(["opencode"]);
    }
    expect(cards.some(c => ["opencode-go", "opencode-zen"].includes(c.info.id))).toBe(false);
  });
  it("does not send saved API keys when querying the public OpenCode catalog", async () => {
    const send = sendOnce({ data: [{ id: "demo-free" }] });
    expect((await probeProvider({ provider: "opencode", apiKey }, send)).valid).toBe(true);
    expect(send.mock.calls[0][1].headers).not.toHaveProperty("Authorization");
  });
  it("rejects malformed success bodies and normalizes different catalog formats", async () => {
    expect(catalogRows({ models: ["m", { id: "m" }, { model: "b" }, null] }).map(m => m.id)).toEqual(["m", "b"]);
    expect(catalogRows([{ name: "c" }])).toMatchObject([{ id: "c" }]);
    for (const payload of [{}, { error: "error", data: [] }, { data: [{}] }]) {
      expect((await probeProvider({ apiKey, baseUrl }, sendOnce(payload))).valid).toBe(false);
    }
  });
});
