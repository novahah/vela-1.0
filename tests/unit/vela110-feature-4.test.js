import { describe, expect, it, vi } from "vitest";
import { catalogRows, probeProvider } from "@/lib/providerProbe.js";

const compatible = { baseUrl: "https://example.invalid/v1", apiKey: "fixture", modelId: "demo" };
const free = { provider: "opencode", modelId: "demo-free" };
const unsupported = () => new Response(null, { status: 405 });
const fallback = answer => vi.fn().mockResolvedValueOnce(unsupported()).mockResolvedValueOnce(answer);

describe("provider catalog probes", () => {
  it.each([
    { data: [] }, { models: [] }, { results: [null, { id: " " }] },
    { data: [{ id: "m", error: "private" }] }, { type: "error", data: ["m"] },
    { success: false, models: ["m"] }, { errors: [{ message: "private" }], data: ["m"] },
  ])("rejects unusable catalog %j without inference", async payload => {
    expect(catalogRows(payload)).toBeNull();
    const send = vi.fn().mockResolvedValueOnce(Response.json(payload));
    const result = await probeProvider(compatible, send);
    expect(result).toMatchObject({ valid: false, statusCode: 200 });
    expect(result.error).not.toContain("private");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("retains valid rows, metadata and order", () => {
    expect(catalogRows({ errors: [], results: [null, { name: " m ", size: 42 }, "m", { model: "n" }] }))
      .toEqual([{ id: "m", name: " m ", size: 42 }, { id: "n", model: "n" }]);
  });

  it.each([
    [[], false], [["paid"], false], [["deepseek-v4-flash-free"], false],
    [["paid", "demo-free"], true], [["big-pickle"], true],
    [[{ id: "demo-free", isFree: false }], false], [[{ id: "demo-free", tier: "paid" }], false],
    [[{ id: "demo-free", isFree: true }], true], [[{ id: "paid-free", tier: "paid" }, "demo-free"], true],
  ])("requires an available Free model in %j", async (data, valid) => {
    const send = vi.fn().mockResolvedValueOnce(Response.json({ data }));
    const result = await probeProvider({ ...free, apiKey: "fixture", type: "anthropic-compatible" }, send);
    expect(result.valid).toBe(valid);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1].headers).toEqual({ Accept: "application/json" });
  });

  it.each([free, { ...compatible, modelId: null }, { ...compatible, modelId: "  " }, { ...compatible, modelId: 3 }])(
    "never posts for Free or without a selected model", async config => {
      const send = vi.fn().mockResolvedValueOnce(unsupported());
      expect(await probeProvider(config, send)).toMatchObject({ valid: false, statusCode: 405 });
      expect(send).toHaveBeenCalledTimes(1);
    },
  );
});

describe("model fallback probes", () => {
  it.each([
    [{ content: null }, "stop", false], [{ content: "" }, "stop", false], [{ content: "  " }, "stop", false],
    [{ content: "" }, "length", true], [{ content: "", reasoning_content: "ok" }, "length", true],
    [{ content: null, reasoning: "ok" }, "stop", true], [{ content: "ok" }, "stop", true],
    [{ content: null, tool_calls: [{ type: "function", function: { name: "demo", arguments: "{}" } }] }, "tool_calls", true],
  ])("checks explicit Chat content %j on %s", async (message, finish_reason, valid) => {
    const send = fallback(Response.json({ choices: [{ message, finish_reason }] }));
    expect(await probeProvider(compatible, send)).toMatchObject({ valid, statusCode: 200 });
  });

  it.each([
    [{}, { choices: [null] }], [{}, { choices: [{}] }], [{}, { choices: [{ message: [] }] }],
    [{}, { choices: [{ message: { content: 42 } }] }],
    [{}, { choices: [{ message: { error: "private" } }] }],
    [{ apiType: "responses" }, { output: [{ type: "message", content: 4 }] }],
    [{}, { choices: [{ message: { role: "user", content: "ping" } }] }],
    [{}, { choices: [{ message: {}, finish_reason: "error" }] }],
    [{ apiType: "responses" }, { output: ["private"] }],
    [{ apiType: "responses" }, { output: [{ type: "error" }] }],
    [{ apiType: "responses" }, { status: "failed", output: [{ type: "message" }] }],
    [{ apiType: "responses" }, { output: [{ type: "message", status: "failed" }] }],
    [{ type: "anthropic-compatible" }, { content: [{ type: "text", text: 2 }] }],
    [{ type: "anthropic-compatible" }, { content: [{ type: "text", text: "" }] }],
    [{}, { choices: [{ message: { content: [null] } }] }],
    [{ apiType: "responses" }, { output: [{ type: "message", content: [{ type: "error" }] }] }],
    [{ apiType: "responses" }, { status: "queued", output: [{ type: "message" }] }],
    [{ type: "anthropic-compatible" }, { role: "user", content: [{ type: "text", text: "ping" }] }],
    [{ type: "anthropic-compatible" }, { stop_reason: "error", content: [{ type: "text", text: "private" }] }],
    [{}, { choices: [{ message: { role: "assistant", content: null, tool_calls: "bad" }, finish_reason: "tool_calls" }] }],
    [{}, { choices: [{ message: { tool_calls: [null] } }] }],
    [{ apiType: "responses" }, { output: [{ type: "message", status: "in_progress", content: [] }] }],
    [{ apiType: "responses" }, { output: [{ type: "reasoning", summary: [null] }] }],
    [{ apiType: "responses" }, { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "" }] }] }],
    [{ type: "anthropic-compatible" }, { content: [{ type: "tool_use", name: "demo", input: 4 }] }],
    [{ type: "anthropic-compatible" }, { content: [{ type: "unknown" }] }],
  ])("rejects invalid HTTP 200 outputs: %j %j", async (config, payload) => {
    const send = fallback(Response.json(payload));
    const result = await probeProvider({ ...compatible, ...config }, send);
    expect(result).toMatchObject({ valid: false, statusCode: 200 });
    expect(result.error).not.toContain("private");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{}, { choices: [{ message: { tool_calls: [{ type: "function", function: { name: "demo", arguments: "{}" } }] } }] }],
    [{ type: "anthropic-compatible" }, { content: [{ type: "tool_use", name: "demo", input: {} }] }],
    [{ apiType: "responses" }, { output: [{ type: "reasoning", summary: [{ type: "summary_text", text: "ok" }] }] }],
    [{ apiType: "responses" }, { status: "incomplete", output: [{ type: "message", content: [{ type: "output_text", text: "" }] }] }],
    [{}, { choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "length" }] }],
    [{ type: "anthropic-compatible" }, { content: [{ type: "thinking", thinking: "ok" }] }],
    [{ apiType: "responses" }, { status: "incomplete", output: [{ type: "reasoning", summary: [] }] }],
  ])("accepts structured or token-limited output: %j", async (config, payload) => {
    const send = fallback(Response.json(payload));
    expect(await probeProvider({ ...compatible, ...config }, send)).toMatchObject({ valid: true, statusCode: 200 });
  });
});

describe("safe provider errors", () => {
  it.each([free, compatible])("distinguishes timeouts from network and malformed JSON errors", async config => {
    for (const error of [new DOMException("private", "AbortError"), { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } }]) {
      const result = await probeProvider(config, vi.fn().mockRejectedValueOnce(error));
      expect(result).toEqual({ valid: false, error: "Dịch vụ phản hồi quá chậm" });
    }
    const offline = await probeProvider(config, vi.fn().mockRejectedValueOnce(new Error("private")));
    expect(offline.valid).toBe(false);
    expect(offline.error).toMatch(/Không kết nối/);
    expect(offline.error).not.toContain("private");
    const malformed = await probeProvider(config, vi.fn().mockResolvedValueOnce(new Response("<html>private")));
    expect(malformed).toMatchObject({ valid: false, statusCode: 200 });
    expect(malformed.error).not.toContain("private");
  });

  it("does not swallow body timeouts on either request", async () => {
    const response = { ok: true, status: 200, json: async () => { throw new DOMException("private", "TimeoutError"); } };
    for (const send of [vi.fn().mockResolvedValueOnce(response), fallback(response)]) {
      expect(await probeProvider(compatible, send)).toEqual({ valid: false, error: "Dịch vụ phản hồi quá chậm" });
    }
  });

  it.each([408, 504])("preserves HTTP timeout status %i", async status => {
    const send = vi.fn().mockResolvedValueOnce(new Response(null, { status }));
    expect(await probeProvider(free, send)).toEqual({ valid: false, statusCode: status, error: `Dịch vụ phản hồi quá chậm (HTTP ${status})` });
  });
});
