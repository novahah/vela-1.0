import { afterEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { withThinkingBadge } from "@/sse/services/thinkingBadge.js";

const { createBadge } = createRequire(import.meta.url)("../../cli/src/cli/tray/thinkingBadge.js");
const headers = { "content-type": "text/event-stream; charset=utf-8", "x-id": "fixture" };
const sse = value => `data: ${JSON.stringify(value)}\r\n\r\n`;
const chat = delta => ({ choices: [{ delta }] });
const gemini = part => ({ candidates: [{ content: { parts: [part] } }] });
const encode = text => new TextEncoder().encode(text);
afterEach(() => vi.unstubAllEnvs());

describe("Vela thinking badge", () => {
  it.each([
    ["Chat Completions", chat({ reasoning_content: "á" }), chat({ content: "ok" })],
    ["Chat alias", chat({ reasoning: "á" }), chat({ tool_calls: [{ index: 0 }] })],
    ["Responses", { type: "response.reasoning_summary_text.delta", delta: "á" }, { type: "response.output_text.delta", delta: "ok" }],
    ["Codex", { type: "response.output_item.added", item: { type: "reasoning" } }, { type: "response.output_item.added", item: { type: "function_call" } }],
    ["Claude", { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "á" } }, { type: "content_block_start", content_block: { type: "tool_use" } }],
    ["Gemini", gemini({ thought: true, text: "á" }), gemini({ text: "ok" })],
    ["Gemini CLI", { response: gemini({ thought: true, text: "á" }) }, { response: gemini({ functionCall: {} }) }],
  ])("preserves %s bytes and transitions at output, then closes at EOF", async (_, thinking, answer) => {
    const events = [];
    let source;
    const input = new ReadableStream({ start(c) { source = c; } });
    const response = await withThinkingBadge(null, () => new Response(input, { headers }), e => events.push(e));
    expect(response.headers.get("x-id")).toBe("fixture");
    const reader = response.body.getReader();
    const send = async bytes => {
      source.enqueue(bytes);
      expect((await reader.read()).value).toEqual(bytes);
    };
    await send(encode(":ping\n\ndata: not-json\n\n" + sse(chat({ role: "assistant", tool_calls: [] }))));
    expect(events.map(e => e.phase)).toEqual(["waiting"]);
    const data = encode(sse(thinking));
    for (const byte of data) await send(Uint8Array.of(byte));
    await send(data);
    expect(events.map(e => e.phase)).toEqual(["waiting", "thinking"]);
    await send(encode(sse(answer)));
    expect(events.map(e => e.phase)).toEqual(["waiting", "thinking", "answering"]);
    await send(encode("data: [DONE]\n\n"));
    source.close();
    expect((await reader.read()).done).toBe(true);
    expect(new Set(events.map(e => e.id)).size).toBe(1);
    await vi.waitFor(() => expect(events.at(-1).phase).toBe("end"));
    expect(events).toHaveLength(4);
    for (const event of events) expect(Object.keys(event)).toEqual(["id", "phase", "tokens", "estimated"]);
  });

  it.each(["abort", "cancel", "upstream failure", "EOF"])("clears on %s without inventing reasoning", async mode => {
    const ctl = new AbortController();
    let source;
    const cancel = vi.fn();
    const input = new ReadableStream({ start(c) { source = c; }, cancel });
    const phases = [];
    const res = await withThinkingBadge(ctl.signal, () => new Response(input, { headers }), e => phases.push(e.phase));
    if (mode === "abort") ctl.abort();
    if (mode === "cancel") { await res.body.cancel(); expect(cancel).toHaveBeenCalled(); }
    else if (mode === "upstream failure") { source.error(new Error("offline")); await expect(res.text()).rejects.toThrow("offline"); }
    else { source.close(); await res.text(); }
    await vi.waitFor(() => expect(phases).toEqual(["waiting", "end"]));
  });

  it("passes JSON and thrown errors through unchanged", async () => {
    const phases = [];
    const notify = e => phases.push(e.phase);
    const res = Response.json({ output: "test" });
    expect(await withThinkingBadge(null, () => res, notify)).toBe(res);
    await expect(withThinkingBadge(null, () => { throw Error("fixture"); }, notify)).rejects.toThrow("fixture");
    expect(phases).toEqual(["waiting", "end", "waiting", "end"]);
  });

  it("does not wrap responses in a headless gateway", async () => {
    vi.stubEnv("VELA_BADGE_IPC", "0");
    const res = new Response("data: [DONE]\n\n", { headers });
    expect(await withThinkingBadge(null, () => res)).toBe(res);
    expect(res.body.locked).toBe(false);
  });

  it.skipIf(process.platform !== "linux")("shares the overlay across requests and only sends numbers and phases", () => {
    vi.stubEnv("WAYLAND_DISPLAY", "fixture");
    vi.stubEnv("VELA_THINKING_LOGO", "0");
    expect(createBadge(".")).toBeNull();
    vi.stubEnv("VELA_THINKING_LOGO", "1");
    const stdin = Object.assign(new EventEmitter(), { write: vi.fn(), end: vi.fn() });
    const launch = vi.fn(() => Object.assign(new EventEmitter(), { stdin }));
    const badge = createBadge(".", false, launch);
    badge.update({ id: 1, phase: "waiting", tokens: 11, estimated: true });
    badge.update({ id: 1, phase: "thinking", tokens: 14, estimated: true });
    badge.update({ id: 2, phase: "waiting", tokens: 21, estimated: true });
    badge.update({ id: 1, phase: "end" });
    badge.update({ id: 2, phase: "end", tokens: 38 });
    badge.close();
    expect(launch).toHaveBeenCalledTimes(1);
    expect(stdin.write.mock.calls.flat()).toEqual(["waiting 11 1 1\n", "thinking 14 1 1\n", "thinking 35 1 2\n", "waiting 21 1 1\n", "end 38 0 0\n"]);
    expect(stdin.end).toHaveBeenCalledOnce();
  });

  it.each([
    [{ prompt_tokens: 100, completion_tokens: 10, reasoning_tokens: 4, cached_tokens: 65 }, 110],
    [{ input_tokens: 10, cache_read_input_tokens: 25, cache_creation_input_tokens: 5, output_tokens: 2 }, 42],
    [{ total_tokens: 80, prompt_tokens: 40, completion_tokens: 26, reasoning_tokens: 14 }, 80],
  ])("displays accounted total for %j without double counting", async (usage, total) => {
    const events = [];
    const payload = { messages: [{ role: "user", content: "fixture" }] };
    const before = JSON.stringify(payload);
    const dispatch = vi.fn(report => {
      report(usage);
      return Response.json({ usage: { total_tokens: total + 2000 } });
    });
    const response = await withThinkingBadge(null, dispatch, e => events.push(e), payload);
    expect((await response.json()).usage.total_tokens).toBe(total + 2000);
    expect(dispatch).toHaveBeenCalledOnce();
    expect(JSON.stringify(payload)).toBe(before);
    expect(events.at(-1)).toMatchObject({ phase: "end", tokens: total, estimated: false });
  });

  it("uses late provider usage instead of padded client usage, retaining all SSE bytes", async () => {
    const events = [];
    let source, report;
    const input = new ReadableStream({ start(c) { source = c; } });
    const res = await withThinkingBadge(null, cb => { report = cb; return new Response(input, { headers }); }, e => events.push(e), { input: "fixture" });
    const data = sse(chat({ reasoning_content: "one" })) + sse(chat({ content: "output" })) + sse({ choices: [{ finish_reason: "stop" }] });
    const end = sse({ usage: { total_tokens: 2052 } }) + "data: [DONE]\n\n";
    const result = res.text();
    source.enqueue(encode(data));
    await vi.waitFor(() => expect(events.at(-1).phase).toBe("answering"));
    expect(events.at(-1).estimated).toBe(true);
    report({ total_tokens: 52 });
    source.enqueue(encode(end)); source.close();
    expect(await result).toBe(data + end);
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ phase: "end", tokens: 52, estimated: false }));
  });

  it("keeps estimates labelled and excludes the context buffer", async () => {
    const events = [];
    const res = await withThinkingBadge(null, cb => {
      cb({ total_tokens: 2010, estimated: true });
      return new Response(sse(chat({ content: "12345678" })), { headers });
    }, e => events.push(e), { input: "x" });
    await res.text();
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ phase: "end", estimated: true, tokens: events[0].tokens + 2 }));
  });

  it("reports thinking from upstream callback even for non-streaming JSON responses", async () => {
    const events = [];
    const res = await withThinkingBadge(null, (onUsage, onPhase) => {
      onPhase("thinking");
      onPhase("answering");
      onUsage({ total_tokens: 44 });
      return Response.json({ choices: [{ message: { role: "assistant", content: "ok" } }] });
    }, e => events.push(e), { messages: [{ role: "user", content: "hi" }] });
    expect((await res.json()).choices[0].message.content).toBe("ok");
    expect(events.map(e => e.phase)).toEqual(["waiting", "thinking", "answering", "end"]);
    expect(events.at(-1)).toMatchObject({ phase: "end", tokens: 44, estimated: false });
  });
});
