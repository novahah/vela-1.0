// Expose bugs caused by OpenAI being the intermediate format: data lost/wrong on source → openai → target.
// Each test describes the EXPECTED-correct behavior. A FAIL is evidence of the bug (with source file:line).
import { describe, it, expect } from "vitest";
import "./registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

const T = (src, tgt, body, provider = null) =>
  translateRequest(src, tgt, "m", body, true, null, provider);

describe("bug: Claude → OpenAI bridge data loss", () => {
  it("maps remote Claude images to OpenAI image_url parts", () => {
    const out = T(FORMATS.CLAUDE, FORMATS.OPENAI, {
      messages: [{ role: "user", content: [
        { type: "text", text: "look" },
        { type: "image", source: { type: "url", url: "https://x.com/a.png" } },
      ] }],
    });
    expect(out.messages[0].content).toEqual([
      { type: "text", text: "look" },
      { type: "image_url", image_url: { url: "https://x.com/a.png" } },
    ]);
  });

  it("ignores incomplete or unsupported image sources without losing text", () => {
    const out = T(FORMATS.CLAUDE, FORMATS.OPENAI, { messages: [{ role: "user", content: [
      { type: "image", source: { type: "url", url: "file:///missing" } },
      { type: "image", source: { type: "url", url: "https://" } },
      { type: "image", source: { type: "base64" } },
      { type: "text", text: "look" },
    ] }] });
    expect(out.messages).toEqual([{ role: "user", content: "look" }]);
  });

  it("preserves thinking on Claude passthrough (no OpenAI bridge)", () => {
    const body = {
      messages: [{ role: "assistant", content: [
        { type: "thinking", thinking: "secret reasoning", signature: "sig" },
        { type: "text", text: "answer" },
      ] }, { role: "user", content: "go" }],
    };
    const out = T(FORMATS.CLAUDE, FORMATS.CLAUDE, body);
    expect(out.messages[0].content[0]).toEqual({ type: "thinking", thinking: "secret reasoning", signature: "sig" });
  });

  it("keeps parallel tool replies together and moves URL images to the next user turn", () => {
    const out = T(FORMATS.CLAUDE, FORMATS.OPENAI, {
      messages: [
        { role: "assistant", content: [
          { type: "tool_use", id: "call_1", name: "shot", input: {} },
          { type: "tool_use", id: "call_2", name: "check", input: {} },
        ] },
        { role: "user", content: [
          { type: "tool_result", tool_use_id: "call_1", content: [
            { type: "image", source: { type: "url", url: "https://example.org/shot.png" } },
            { type: "text", text: "shot" },
          ] },
          { type: "tool_result", tool_use_id: "call_2", is_error: false, content: "ok" },
          { type: "text", text: "inspect" },
        ] },
      ],
    });
    expect(out.messages.slice(1)).toEqual([
      { role: "tool", tool_call_id: "call_1", content: "shot" },
      { role: "tool", tool_call_id: "call_2", content: "ok" },
      { role: "user", content: [
        { type: "text", text: "[Image from tool result call_1]" },
        { type: "image_url", image_url: { url: "https://example.org/shot.png" } },
        { type: "text", text: "inspect" },
      ] },
    ]);
  });

  it("encodes tool failure in text, not an unsupported OpenAI field", () => {
    const out = T(FORMATS.CLAUDE, FORMATS.OPENAI, {
      messages: [
        { role: "assistant", content: [{ type: "tool_use", id: "call_1", name: "f", input: {} }] },
        { role: "user", content: [
          { type: "tool_result", tool_use_id: "call_1", is_error: true, content: "boom" },
        ] },
      ],
    });
    const tool = out.messages[1];
    expect(tool).toEqual({ role: "tool", tool_call_id: "call_1", content: expect.any(String) });
    expect(JSON.parse(tool.content)).toEqual({ is_error: true, content: "boom" });
  });

  it("passes tool failures to CommandCode as native error-text", () => {
    const out = T(FORMATS.CLAUDE, FORMATS.COMMANDCODE, { messages: [
      { role: "assistant", content: [{ type: "tool_use", id: "call_1", name: "f", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "call_1", is_error: true,
        content: [{ type: "text", text: "failed" }] }] },
    ] }, "commandcode");
    expect(out.params.messages[1].content[0].output).toEqual({ type: "error-text", value: "failed" });
  });

  it("never stringifies private thinking as fallback tool output", () => {
    const out = T(FORMATS.CLAUDE, FORMATS.OPENAI, { messages: [
      { role: "assistant", content: [{ type: "tool_use", id: "call_1", name: "check", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "call_1", content: [
        { type: "redacted_thinking", data: "opaque" },
        { type: "thinking", thinking: "private", signature: "foreign" },
      ] }] },
    ] });
    expect(out.messages[1]).toEqual({ role: "tool", tool_call_id: "call_1", content: "" });
    expect(JSON.stringify(out)).not.toMatch(/opaque|private|foreign/);
  });

  it("keeps separate text parts when they carry cache boundaries", () => {
    const parts = [
      { type: "text", text: "prefix", cache_control: { type: "ephemeral" } },
      { type: "text", text: "tail" },
    ];
    const out = T(FORMATS.CLAUDE, FORMATS.OPENAI, {
      messages: [{ role: "user", content: structuredClone(parts) }],
    }, "alicode");
    expect(out.messages[0].content).toEqual(parts);
  });

  it("maps Claude {type: 'none'} to OpenAI's no-tool choice", () => {
    const out = T(FORMATS.CLAUDE, FORMATS.OPENAI, {
      messages: [{ role: "user", content: "hi" }],
      tools: [{ name: "f", input_schema: { type: "object" } }],
      tool_choice: { type: "none" },
    });
    expect(out.tool_choice).toBe("none");
  });

  it("keeps all system text without sending Claude cache metadata", () => {
    const out = T(FORMATS.CLAUDE, FORMATS.OPENAI, {
      system: [
        { type: "text", text: "rule1", cache_control: { type: "ephemeral" } },
        { type: "text", text: "rule2" },
      ],
      messages: [{ role: "user", content: "hi" }],
    });
    const sys = out.messages.find((m) => m.role === "system");
    expect(sys).toEqual({ role: "system", content: "rule1\nrule2" });
  });
});

describe("bug: tool_call id stability across bridge", () => {
  // toolCallHelper.js:29-31 — sanitize changes tc.id but tool_call_id in another message may drift
  it("sanitized tool id stays matched between call and result", () => {
    const out = T(FORMATS.OPENAI, FORMATS.OPENAI, {
      messages: [
        { role: "assistant", tool_calls: [
          { id: "call/with:bad*chars", type: "function", function: { name: "f", arguments: "{}" } },
        ] },
        { role: "tool", tool_call_id: "call/with:bad*chars", content: "ok" },
      ],
    });
    const asst = out.messages.find((m) => m.role === "assistant");
    const tool = out.messages.find((m) => m.role === "tool");
    expect(tool.tool_call_id, "id mismatch after sanitize").toBe(asst.tool_calls[0].id);
  });
});

describe("bug: empty content message handling", () => {
  // openaiHelper.js:49-51,66-71 — empty content → {text:""} then filtered out
  it("assistant message with only tool_calls is not dropped", () => {
    const out = T(FORMATS.OPENAI, FORMATS.OPENAI, {
      messages: [
        { role: "user", content: "do it" },
        { role: "assistant", content: "", tool_calls: [
          { id: "call_1", type: "function", function: { name: "f", arguments: "{}" } },
        ] },
        { role: "tool", tool_call_id: "call_1", content: "done" },
      ],
    });
    const asst = out.messages.find((m) => m.role === "assistant" && m.tool_calls);
    expect(asst, "assistant tool_calls message dropped").toBeTruthy();
  });
});
