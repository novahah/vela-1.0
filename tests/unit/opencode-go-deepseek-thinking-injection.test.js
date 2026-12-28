/**
 * opencode-go DeepSeek models on the claude→claude /messages passthrough need
 * the same thinking-block handling as the official deepseek provider (#3332):
 * keep existing thinking blocks verbatim, and inject an UNSIGNED placeholder
 * on tool_use turns that carry none while thinking is enabled — upstream 400s
 * with "The content[].thinking in the thinking mode must be passed back to the
 * API" otherwise. The gate is model-based because opencode-go also serves
 * non-DeepSeek models over /messages (minimax, qwen) that must stay untouched.
 *
 * Signed placeholders were also accepted live (2026-08-15, opencode.go /messages),
 * but unsigned mirrors the official deepseek provider behavior exactly.
 */
import { once } from "node:events";
import { createServer } from "node:http";
import "../translator/registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { OpenCodeGoExecutor } from "../../open-sse/executors/opencode-go.js";
import { resolveTransport } from "../../open-sse/services/provider.js";
import { openaiResponsesToOpenAIRequest } from "../../open-sse/translator/request/openai-responses.js";
import { describe, it, expect } from "vitest";
import { prepareClaudeRequest } from "../../open-sse/translator/formats/claude.js";

function makeBody(model) {
  return {
    model,
    max_tokens: 2048,
    thinking: { type: "enabled", budget_tokens: 1024 },
    messages: [
      {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "toolu_1",
            name: "get_weather",
            input: { city: "Paris" },
          },
        ],
      },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "toolu_1", content: "18C" },
        ],
      },
    ],
  };
}

function firstBlock(body) {
  return body.messages[0].content[0];
}

describe("prepareClaudeRequest — opencode-go DeepSeek thinking pass-back", () => {
  it.each(["enabled", "adaptive"])("injects an unsigned thinking placeholder when thinking is %s", (type) => {
    const body = makeBody("opencode-go/deepseek-v4.1-flash");
    body.thinking = type === "adaptive" ? { type } : body.thinking;
    const out = prepareClaudeRequest(
      body,
      "opencode-go",
    );

    const block = firstBlock(out);
    expect(block.type).toBe("thinking");
    expect(block.signature).toBeUndefined();
    expect(out.messages[0].content).toHaveLength(2); // placeholder + tool_use
  });

  it("does not inject a thinking placeholder when thinking is disabled", () => {
    const body = makeBody("opencode-go/deepseek-v4.1-flash");
    body.thinking = { type: "disabled" };
    const out = prepareClaudeRequest(body, "opencode-go");
    expect(firstBlock(out).type).toBe("tool_use");
  });

  it("keeps an existing thinking block verbatim (no re-sign, no duplicate)", () => {
    const body = makeBody("opencode-go/deepseek-v4-flash");
    const realThinking = {
      type: "thinking",
      thinking: "actual reasoning",
      signature: "sig_from_upstream",
    };
    body.messages[0].content.unshift(realThinking);

    const out = prepareClaudeRequest(body, "opencode-go");

    const thinking = out.messages[0].content.filter(
      (b) => b.type === "thinking",
    );
    expect(thinking).toHaveLength(1);
    expect(thinking[0]).toEqual(realThinking);
  });

  it("leaves non-DeepSeek opencode-go models untouched (minimax rides /messages too)", () => {
    const out = prepareClaudeRequest(
      makeBody("opencode-go/minimax-m3"),
      "opencode-go",
    );

    expect(out.messages[0].content).toHaveLength(1); // tool_use only
    expect(firstBlock(out).type).toBe("tool_use");
  });

  it("official deepseek provider keeps injecting unsigned placeholders (regression)", () => {
    const out = prepareClaudeRequest(makeBody("deepseek-v4-pro"), "deepseek");

    const block = firstBlock(out);
    expect(block.type).toBe("thinking");
    expect(block.signature).toBeUndefined();
  });
});

describe("OpenCode Go DeepSeek Responses replay (#3332)", () => {
  const executor = new OpenCodeGoExecutor();
  const model = "deepseek-v4.1-flash";
  const runtimeTransport = resolveTransport("opencode-go", "openai-responses");
  const user = { type: "message", role: "user", content: [{ type: "input_text", text: "weather?" }] };
  const answer = { type: "message", role: "assistant", content: [{ type: "output_text", text: "18C" }] };
  const call = { type: "function_call", name: "weather", call_id: "call_1", arguments: "{}" };
  const output = { type: "function_call_output", call_id: call.call_id, output: "18C" };
  const summary = text => ({ type: "reasoning", summary: [{ type: "summary_text", text }] });
  const bodyFor = input => ({ model, input, stream: true, store: false, reasoning: { effort: "high" } });
  const wire = (body, id = model) => executor.transformRequest(id, body, true, { runtimeTransport });

  it("adds one native placeholder per missing assistant turn, grouping parallel calls", () => {
    const second = { ...call, call_id: "call_2" };
    const secondOutput = { ...output, call_id: second.call_id };
    const body = bodyFor([user, call, second, output, secondOutput, answer, user]);
    const original = structuredClone(body);
    const sent = wire(body);
    expect(sent.input).toEqual([user, summary("."), call, second, output, secondOutput, summary("."), answer, user]);
    expect(wire(sent)).toEqual(sent);
    expect(body).toEqual(original);
    expect(openaiResponsesToOpenAIRequest(model, sent, true).messages
      .filter(m => m.role === "assistant").map(m => m.reasoning_content)).toEqual([".", "."]);
  });

  it("keeps text summaries, not foreign IDs, encrypted payloads, or empty items", () => {
    const replay = { ...summary("forecast"), id: "rs_old", encrypted_content: "foreign" };
    const opaque = { type: "reasoning", summary: [], encrypted_content: "foreign" };
    const body = bodyFor([user, replay, call, output, opaque, answer, user]);
    expect(wire(body, "opencode-go/deepseek-v4-pro(max)").input)
      .toEqual([user, summary("forecast"), call, output, summary("."), answer, user]);
    expect(replay.encrypted_content).toBe("foreign");
  });

  it("replays reasoning-bearing history even when the next request omits effort", () => {
    const previous = { type: "reasoning", content: [{ type: "reasoning_text", text: "saved text" }] };
    const opaque = { type: "reasoning", encrypted_content: "fixture", summary: [] };
    const sent = wire({ model, input: [user, previous, call, output, opaque, answer, user] });
    expect(sent.input).toEqual([user, summary("saved text"), call, output, summary("."), answer, user]);
    expect(sent).not.toHaveProperty("reasoning");
  });

  it("does not attach a stale summary across user and tool-output boundaries", () => {
    const bare = { role: "assistant", content: "answer" };
    const badCall = { ...call, name: " " };
    expect(wire(bodyFor([summary("old"), user, badCall, summary("stale"), output, bare, user])).input)
      .toEqual([user, output, summary("."), bare, user]);
    expect(wire(bodyFor([user, badCall])).input).toEqual([user]);
  });

  it.each(["none", "off"])("does not restore old summaries when the translator normalizes %s to omitted effort", effort => {
    const body = { model, reasoning: { effort }, input: [user, summary("old"), answer, user] };
    const translated = translateRequest("openai-responses", "openai-responses", model, body, true, {}, "opencode-go");
    expect(translated).not.toHaveProperty("reasoning");
    expect(wire(translated).input).toEqual([user, answer, user]);
  });

  it("leaves first turns, disabled reasoning and non-DeepSeek transports alone", () => {
    const history = [user, answer, user];
    expect(wire(bodyFor([user])).input).toEqual([user]);
    expect(wire({ ...bodyFor(history), reasoning: { effort: "none" } }).input).toEqual(history);
    expect(wire({ model, input: history }).input).toEqual(history);
    expect(wire(bodyFor([user, summary("old"), answer, user]), "muse-spark-1.3-contributor").input).toEqual(history);
    expect(executor.transformRequest(model, { messages: [{ role: "assistant", content: "ok" }] }, true)
      .messages[0].reasoning_content).toBe(" ");
  });

  it("keeps a Codex-shaped store=false replay at HTTP 200 on a validating loopback fixture", async () => {
    const body = {
      ...bodyFor([user, { type: "reasoning", id: "rs_old", encrypted_content: "opaque", summary: [] }, call, output]),
      instructions: "Use the supplied tool.", tools: [{ type: "function", name: call.name, parameters: { type: "object", properties: {} } }],
      include: ["reasoning.encrypted_content"], max_output_tokens: 128,
    };
    const original = structuredClone(body);
    let received;
    const server = createServer(async (req, res) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      received = JSON.parse(raw);
      // A real HTTP exchange, not a live provider. Reject missing pass-back or a Chat-shaped wire.
      const assistant = openaiResponsesToOpenAIRequest(model, received, true).messages.find(m => m.role === "assistant");
      const valid = req.method === "POST" && req.url === "/v1/responses" && assistant?.reasoning_content?.trim()
        && received.store === false && received.stream === true && received.reasoning?.effort === "high"
        && !received.messages && !received.thinking && !received.reasoning_effort
        && !received.input.some(item => item.encrypted_content || item.id === "rs_old");
      res.writeHead(valid ? 200 : 400, { "content-type": "text/event-stream" });
      res.end(valid ? 'data: {"type":"response.completed"}\n\n' : "invalid replay");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}/v1/responses`;
      const { response } = await executor.execute({ model, body, stream: true, clientTool: "codex",
        credentials: { apiKey: "fixture-only", runtimeTransport: { ...runtimeTransport, baseUrl } } });
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("response.completed");
      expect(received).toEqual({ ...original, input: [user, summary("."), call, output], reasoning: { effort: "high", summary: "auto" } });
      expect(body).toEqual(original);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });
});
