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

describe("Responses tool and instruction continuity", () => {
  const tools = [{ type: "function", function: { name: "read", parameters: { type: "object" } } }];
  it.each(["function_call_output", "custom_tool_call_output"])("does not reuse a stale summary after %s", type => {
    const out = R2O({ input: [
      { type: "reasoning", summary: [{ type: "summary_text", text: "prior" }], encrypted_content: "previous" },
      { type, call_id: "last", output: "value" },
      { role: "assistant", content: "answer" },
    ] });
    expect(out.messages.at(-1)).toEqual({ role: "assistant", content: "answer" });
  });

  it("keeps all nonempty system and developer messages in order", () => {
    const out = O2R({ messages: [
      { role: "developer", content: "  " },
      { role: "system", content: "  # Heading\n    sample" },
      { role: "developer", content: [{ type: "text", text: "Part A" }, { type: "text", text: "Part B" }] },
      { role: "user", content: "Hello" },
      { role: "system", content: "Final instruction" },
    ] });
    expect(out.instructions).toBe("  # Heading\n    sample\n\nPart A\nPart B\n\nFinal instruction");
    expect(out.input.map(item => item.role)).toEqual(["user"]);
  });

  it.each(["none", "required", "auto"])('preserves tool_choice "%s" and disabled parallel calls', tool_choice => {
    const out = O2R({ messages: [{ role: "user", content: "Hello" }], tools, tool_choice, parallel_tool_calls: false });
    expect(out).toMatchObject({ tool_choice, parallel_tool_calls: false });
  });

  it("flattens named tool choices and ignores references to removed functions", () => {
    const request = name => O2R({ messages: [{ role: "user", content: "go" }], tools,
      tool_choice: { type: "function", function: { name } }, parallel_tool_calls: true });
    expect(request("read")).toMatchObject({ tool_choice: { type: "function", name: "read" }, parallel_tool_calls: true });
    expect(request("stale")).not.toHaveProperty("tool_choice");
  });

  it("drops only the output of a rejected call, allowing later reuse of the id", () => {
    const call = (id, name) => ({ id, type: "function", function: { name, arguments: "{}" } });
    const result = (tool_call_id, content) => ({ role: "tool", tool_call_id, content });
    const out = O2R({ messages: [
      { role: "assistant", content: null, tool_calls: [call("a", " "), call("b", "read")] },
      result("b", "first"), result("a", "orphan"),
      { role: "assistant", content: null, tool_calls: [call("a", "read")] }, result("a", "second"),
    ] });
    expect(out.input.filter(i => i.type === "function_call_output").map(i => i.output)).toEqual(["first", "second"]);
  });

  it("keeps separate parallel calls whose long ids start with the same 64 characters", () => {
    const ids = ["A", "B"].map(end => "call_" + "x".repeat(80) + end);
    const out = O2R({ messages: [
      { role: "assistant", content: null, tool_calls: ids.map(id => ({ id, type: "function", function: { name: "read", arguments: "{}" } })) },
      ...[...ids].reverse().map(tool_call_id => ({ role: "tool", tool_call_id, content: "ok" })),
    ] });
    const [a, b, second, first] = out.input.map(item => item.call_id);
    expect(a).not.toBe(b);
    expect([first, second]).toEqual([a, b]);
    for (const id of [a, b]) expect(id).toMatch(/^[\w-]{1,64}$/);
  });
});
