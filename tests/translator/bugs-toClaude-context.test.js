// OpenAI-format CLI → Claude provider. Context pollution + lossy mapping on the openai→claude leg.
import { describe, it, expect } from "vitest";
import "./registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { prepareClaudeRequest } from "../../open-sse/translator/formats/claude.js";

// anthropic-compatible provider so prepareClaudeRequest runs the openai→claude path
const T = (body) =>
  translateRequest(FORMATS.OPENAI, FORMATS.CLAUDE, "m", body, true, null, "anthropic-compatible-x");

describe("OpenAI → Claude context mapping", () => {
  it("does not inject Claude Code system prompt for compatible providers", () => {
    const out = T({ messages: [{ role: "user", content: "hi" }] });
    expect(JSON.stringify(out.system ?? []), "Claude Code prompt injected").not.toContain("Claude Code");
  });

  it("keeps caller instructions on a Responses → compatible Messages request", () => {
    const out = translateRequest(FORMATS.OPENAI_RESPONSES, FORMATS.CLAUDE, "m", {
      instructions: "Reply in Vietnamese", input: "hi",
    }, true, null, "anthropic-compatible-local");
    expect(out.system.map(b => b.text)).toEqual(["Reply in Vietnamese"]);
  });

  it("maps plain assistant reasoning to unsigned thinking on a compatible transport", () => {
    const out = T({
      messages: [
        { role: "user", content: "q" },
        { role: "assistant", content: "a", reasoning_content: "my hidden reasoning" },
        { role: "user", content: "next" },
      ],
    });
    const assistant = out.messages.find(m => m.role === "assistant");
    expect(assistant.content[0]).toEqual({ type: "thinking", thinking: "my hidden reasoning" });
    expect(assistant.content[1]).toMatchObject({ type: "text", text: "a" });
  });

  it.each(["claude", "anthropic", "unknown"])("does not invent signed thinking for %s", (provider) => {
    const out = translateRequest(FORMATS.OPENAI, FORMATS.CLAUDE, "m", {
      messages: [
        { role: "user", content: "q" },
        { role: "assistant", content: "a", reasoning_content: "private text", reasoning_opaque: "opaque" },
        { role: "user", content: "next" },
      ],
    }, true, null, provider);
    const assistant = out.messages.find(m => m.role === "assistant");
    expect(assistant.content).toEqual([expect.objectContaining({ type: "text", text: "a" })]);
    expect(JSON.stringify(out)).not.toMatch(/private text|opaque/);
  });

  it("uses real reasoning before tool_use on a text-only transport", () => {
    const out = translateRequest(FORMATS.OPENAI, FORMATS.CLAUDE, "deepseek-v4-pro", {
      thinking: { type: "enabled" },
      messages: [
        { role: "user", content: "q" },
        { role: "assistant", content: null, reasoning_content: "inspect", tool_calls: [
          { id: "call_1", type: "function", function: { name: "read", arguments: "{}" } },
        ] },
        { role: "tool", tool_call_id: "call_1", content: "ok" },
      ],
    }, true, null, "deepseek");
    expect(out.messages[1].content).toEqual([
      { type: "thinking", thinking: "inspect" },
      expect.objectContaining({ type: "tool_use", id: "call_1" }),
    ]);
  });

  it("does not copy signed or redacted blocks out of OpenAI history", () => {
    const out = T({ messages: [
      { role: "user", content: "q" },
      { role: "assistant", content: [
        { type: "thinking", thinking: "private text", signature: "foreign" },
        { type: "redacted_thinking", data: "opaque" },
        { type: "text", text: "answer" },
      ] },
      { role: "user", content: "next" },
    ] });
    expect(out.messages[1].content).toEqual([expect.objectContaining({ type: "text", text: "answer" })]);
    expect(JSON.stringify(out)).not.toMatch(/private text|foreign|opaque/);
  });

  it("keeps one plain thinking block without copying opaque extensions", () => {
    const out = T({ messages: [
      { role: "user", content: "q" },
      { role: "assistant", reasoning_content: "duplicate", content: [
        { type: "thinking", thinking: "original", reasoning_opaque: "private" },
        { type: "text", text: "a" },
      ] },
      { role: "user", content: "next" },
    ] });
    expect(out.messages[1].content).toEqual([
      { type: "thinking", thinking: "original" },
      expect.objectContaining({ type: "text", text: "a" }),
    ]);
  });

  it("preserves tool_choice=none", () => {
    const out = T({
      messages: [{ role: "user", content: "hi" }],
      tools: [{ type: "function", function: { name: "f", parameters: { type: "object", properties: {} } } }],
      tool_choice: "none",
    });
    expect(out.tool_choice).toEqual({ type: "none" });
  });

  it("omits unsupported input_audio without losing adjacent text", () => {
    const out = T({
      messages: [{ role: "user", content: [
        { type: "text", text: "transcribe" },
        { type: "input_audio", input_audio: { data: "AUDIO_B64", format: "wav" } },
      ] }],
    });
    expect(out.messages[0].content).toEqual([{ type: "text", text: "transcribe" }]);
    expect(JSON.stringify(out)).not.toContain("AUDIO_B64");
  });

  it("rejects unsupported audio-only turns instead of inventing user text", () => {
    const audio = { role: "user", content: [{ type: "input_audio", input_audio: { data: "YQ==", format: "wav" } }] };
    expect(T({ messages: [audio] })).toBeNull();
    expect(T({ messages: [{ role: "user", content: "q" }, { role: "assistant", content: "a" }, audio] })).toBeNull();
  });

  it("filters unsupported tool content without discarding native documents or references", () => {
    const audio = { type: "input_audio", input_audio: { data: "YQ==", format: "wav" } };
    const document = { type: "document", source: { type: "text", media_type: "text/plain", data: "report" } };
    const reference = { type: "tool_reference", tool_name: "search" };
    const out = T({ messages: [
      { role: "user", content: "inspect" },
      { role: "assistant", tool_calls: ["a", "b"].map(id => ({
        id, type: "function", function: { name: "lookup", arguments: "{}" },
      })) },
      { role: "tool", tool_call_id: "a", content: [audio] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "b", content: [
        document, audio, reference, { type: "redacted_thinking", data: "opaque" },
      ] }] },
    ] });
    expect(out.messages[2].content).toMatchObject([
      { type: "tool_result", tool_use_id: "a", content: "" },
      { type: "tool_result", tool_use_id: "b", content: [document, reference] },
    ]);
    expect(JSON.stringify(out)).not.toMatch(/input_audio|opaque/);
  });

  // openai-to-claude.js:235-251 — remote http image_url is kept (regression guard)
  it("remote http image_url is preserved", () => {
    const out = T({
      messages: [{ role: "user", content: [
        { type: "text", text: "see" },
        { type: "image_url", image_url: { url: "https://x.com/pic.png" } },
      ] }],
    });
    expect(JSON.stringify(out), "remote image dropped").toContain("pic.png");
  });

  // claude.js hasValidContent() — a user message whose content is only an
  // image (no text block) was filtered out by prepareClaudeRequest's
  // "drop empty messages" pass, so an image-only turn (e.g. a vision
  // describe request with no accompanying prompt text in the user message)
  // produced an empty `messages` array and Anthropic rejected the request
  // with "messages: at least one message is required".
  it("user message with only an image is not dropped as empty", () => {
    const out = T({
      messages: [
        { role: "system", content: "Describe the image." },
        { role: "user", content: [
          { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
        ] },
      ],
    });
    expect(out.messages.length, "image-only user message was dropped").toBeGreaterThan(0);
    expect(out.messages[0].content).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "image" })])
    );
  });

  // prepareClaudeRequest reconciles max_tokens vs thinking.budget_tokens.
  // applyThinking runs after adjustMaxTokens caps max_tokens, so a claude-budget
  // model at "max" effort (budget 128000) can exceed the clamped max_tokens and
  // trip Anthropic's "max_tokens > budget_tokens" rule (400). See claude.js.
  describe("max_tokens vs thinking.budget_tokens reconciliation", () => {
    // 64k-ceiling model (maxOutput 64000) + max-effort budget 128000: budget alone
    // exceeds the ceiling → cap max_tokens at 64000 and shrink budget below it.
    it("max effort budget on a 64k model → budget < max_tokens ≤ 64000", () => {
      const out = prepareClaudeRequest({
        model: "claude-opus-4-20250514",
        max_tokens: 64000,
        thinking: { type: "enabled", budget_tokens: 128000 },
        messages: [{ role: "user", content: "q" }],
      }, "anthropic");
      expect(out.max_tokens).toBe(64000);
      expect(out.thinking.budget_tokens).toBeLessThan(out.max_tokens);
      expect(out.thinking.budget_tokens).toBeGreaterThan(0);
    });

    // Budget fits under the ceiling but exceeds a small client max_tokens →
    // raise max_tokens to fit, preserving the requested thinking depth.
    it("xhigh budget with a low client max_tokens → raise max_tokens, preserve budget", () => {
      const out = prepareClaudeRequest({
        model: "claude-opus-4-20250514",
        max_tokens: 16000,
        thinking: { type: "enabled", budget_tokens: 32768 },
        messages: [{ role: "user", content: "q" }],
      }, "anthropic");
      expect(out.thinking.budget_tokens).toBe(32768);
      expect(out.max_tokens).toBe(33792); // 32768 + 1024, under the 64000 ceiling
    });

    // Budget already below max_tokens → nothing to reconcile.
    it("high budget under max_tokens → both unchanged", () => {
      const out = prepareClaudeRequest({
        model: "claude-opus-4-20250514",
        max_tokens: 64000,
        thinking: { type: "enabled", budget_tokens: 24576 },
        messages: [{ role: "user", content: "q" }],
      }, "anthropic");
      expect(out.max_tokens).toBe(64000);
      expect(out.thinking.budget_tokens).toBe(24576);
    });

    // Non-budget thinking shapes (adaptive / disabled) carry no budget_tokens →
    // the reconciliation must never touch them.
    it("adaptive thinking (no budget_tokens) is left untouched", () => {
      const out = prepareClaudeRequest({
        model: "claude-opus-4-20250514",
        max_tokens: 64000,
        thinking: { type: "adaptive" },
        messages: [{ role: "user", content: "q" }],
      }, "anthropic");
      expect(out.max_tokens).toBe(64000);
      expect(out.thinking).toEqual({ type: "adaptive" });
    });

    // Lifted ceiling: a claude-budget model whose caps declare maxOutput 128000
    // (e.g. fable) may use the full budget at max effort instead of being pinned
    // to the conservative 64000 default.
    it("max effort budget on a 128k model → max_tokens up to 128000, budget preserved just under", () => {
      const out = prepareClaudeRequest({
        model: "claude-fable-5",
        max_tokens: 64000,
        thinking: { type: "enabled", budget_tokens: 128000 },
        messages: [{ role: "user", content: "q" }],
      }, "anthropic");
      expect(out.max_tokens).toBe(128000);
      expect(out.thinking.budget_tokens).toBe(126976); // 128000 - 1024
      expect(out.thinking.budget_tokens).toBeLessThan(out.max_tokens);
    });

    // Regression: a default 64k-ceiling model still clamps an over-large client
    // max_tokens down to 64000 (the lift is per-model, not global).
    it("over-large client max_tokens on a 64k model is still clamped to 64000", () => {
      const out = prepareClaudeRequest({
        model: "claude-opus-4-20250514",
        max_tokens: 120000,
        messages: [{ role: "user", content: "q" }],
      }, "anthropic");
      expect(out.max_tokens).toBe(64000);
    });

    // Lifted ceiling for a 128k model: a large client max_tokens is now allowed
    // through instead of being clamped to 64000.
    it("large client max_tokens on a 128k model is allowed up to maxOutput", () => {
      const out = prepareClaudeRequest({
        model: "claude-fable-5",
        max_tokens: 100000,
        messages: [{ role: "user", content: "q" }],
      }, "anthropic");
      expect(out.max_tokens).toBe(100000);
    });
  });

  it("DeepSeek Claude transport adds a thinking placeholder before tool_use in thinking mode", () => {
    const out = prepareClaudeRequest({
      model: "deepseek-v4-pro",
      thinking: { type: "enabled" },
      messages: [
        { role: "user", content: [{ type: "text", text: "q" }] },
        { role: "assistant", content: [{ type: "tool_use", id: "toolu_1", name: "Read", input: { file_path: "x" } }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "ok" }] },
        { role: "user", content: [{ type: "text", text: "continue" }] },
      ],
    }, "deepseek");

    const assistant = out.messages.find((m) => m.role === "assistant");
    expect(assistant.content[0]).toEqual({ type: "thinking", thinking: "." });
    expect(assistant.content[1]).toEqual(expect.objectContaining({ type: "tool_use", id: "toolu_1" }));
    expect(assistant.content[0].signature).toBeUndefined();
  });
});
