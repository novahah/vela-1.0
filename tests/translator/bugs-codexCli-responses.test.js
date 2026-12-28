// Real Codex CLI requests (OpenAI Responses API: { input:[], instructions }) → providers.
import { describe, it, expect } from "vitest";
import "./registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

const R2O = (body) => translateRequest(FORMATS.OPENAI_RESPONSES, FORMATS.OPENAI, "m", body, true, null, null);
const O2R = (body) => translateRequest(FORMATS.OPENAI, FORMATS.OPENAI_RESPONSES, "m", body, true, null, null);

describe("Codex CLI Responses → OpenAI", () => {
  it.each(["function_call", "custom_tool_call"])("discards unnamed %s and its orphaned output", type => {
    const out = R2O({ input: [
      { role: "user", content: "hi" },
      { type, call_id: "bad", name: "  ", arguments: "{}" },
      { type: type + "_output", call_id: "bad", output: "invalid" },
    ] });
    expect(out.messages).toEqual([{ role: "user", content: "hi" }]);
  });

  it("keeps the valid call and its result alongside a nameless one", () => {
    const out = R2O({ input: [
      { type: "function_call", call_id: "bad", name: "" },
      { type: "function_call", call_id: "ok", name: "read", arguments: "{}" },
      { type: "function_call_output", call_id: "bad", output: "invalid" },
      { type: "function_call_output", call_id: "ok", output: "value" },
    ] });
    expect(out.messages).toMatchObject([
      { role: "assistant", tool_calls: [{ id: "ok", function: { name: "read" } }] },
      { role: "tool", tool_call_id: "ok", content: "value" },
    ]);
  });

  it("function_call arguments end up as a string", () => {
    const out = R2O({
      input: [{ type: "function_call", call_id: "c1", name: "f", arguments: { a: 1 } }],
    });
    const asst = out.messages.find((m) => m.tool_calls);
    expect(typeof asst.tool_calls[0].function.arguments).toBe("string");
  });

  it("keeps file ids as typed references and URLs as images", () => {
    const out = R2O({ input: [{ type: "message", role: "user", content: [
      { type: "input_image", file_id: "file-abc" },
      { type: "input_image", image_url: "https://example.invalid/image", detail: "high" },
      { type: "input_file", file_id: "file-doc" },
    ] }] });
    expect(out.messages[0].content).toEqual([
      { type: "file", file: { file_id: "file-abc" } },
      { type: "image_url", image_url: { url: "https://example.invalid/image", detail: "high" } },
      { type: "file", file: { file_id: "file-doc" } },
    ]);
    expect(O2R(out).input[0].content[0]).toEqual({ type: "input_file", file_id: "file-abc" });
  });
});

describe("OpenAI → Codex Responses (reverse)", () => {
  it("maps developer messages to Responses API instructions", () => {
    const out = O2R({
      messages: [
        { role: "developer", content: "Follow the project rules." },
        { role: "user", content: "Hello" },
      ],
    });

    expect(out.instructions).toBe("Follow the project rules.");
    expect(out.input).toEqual([
      { type: "message", role: "user", content: [{ type: "input_text", text: "Hello" }] },
    ]);
  });

  // openai-responses.js:13 — clampCallId NOT applied on Responses→Chat; but here Chat→Responses must clamp
  it("call_id longer than 64 chars is clamped", () => {
    const longId = "call_" + "x".repeat(80);
    const out = O2R({
      messages: [
        { role: "assistant", content: null, tool_calls: [
          { id: longId, type: "function", function: { name: "f", arguments: "{}" } },
        ] },
        { role: "tool", tool_call_id: longId, content: "ok" },
      ],
    });
    const fc = out.input.find((i) => i.type === "function_call");
    expect(fc.call_id.length).toBeLessThanOrEqual(64);
  });
});
