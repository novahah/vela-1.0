// OpenAI → Gemini / Cursor / CommandCode request translation.
import { describe, it, expect } from "vitest";
import "./registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { DEFAULT_MIN_TOKENS } from "../../open-sse/config/runtimeConfig.js";

const O2G = (body) => translateRequest(FORMATS.OPENAI, FORMATS.GEMINI, "m", body, true, null, "gemini");
const O2C = (body) => translateRequest(FORMATS.OPENAI, FORMATS.CURSOR, "m", body, true, null, "cursor");
const O2CC = (body) => translateRequest(FORMATS.OPENAI, FORMATS.COMMANDCODE, "m", body, true, null, "commandcode");

describe("OpenAI → Gemini", () => {
  it.each([FORMATS.GEMINI, FORMATS.GEMINI_CLI])("keeps all system messages in order for %s", (target) => {
    const out = translateRequest(FORMATS.OPENAI, target, "m", {
      messages: [
        { role: "system", content: "RULE_ONE" },
        { role: "system", content: [{ type: "text", text: "RULE_TWO" }] },
        { role: "user", content: "hi" },
        { role: "system", content: "RULE_THREE" },
        { role: "system", content: "" },
      ],
    }, true, null, target);
    const request = target === FORMATS.GEMINI_CLI ? out.request : out;
    expect(request.systemInstruction).toEqual({
      role: "user",
      parts: [{ text: "RULE_ONE" }, { text: "RULE_TWO" }, { text: "RULE_THREE" }],
    });
    expect(request.contents).toEqual([{ role: "user", parts: [{ text: "hi" }] }]);
  });

  it("keeps a lone system prompt as the required user turn", () => {
    const out = O2G({ messages: [{ role: "system", content: "hi" }] });
    expect(out.systemInstruction).toBeUndefined();
    expect(out.contents).toEqual([{ role: "user", parts: [{ text: "hi" }] }]);
  });
});

describe("OpenAI → Cursor", () => {
  // openai-to-cursor.js:14 — chat messages are text-only; MCP result images are a different wire type.
  it.fails("image content is preserved", () => {
    const out = O2C({
      messages: [{ role: "user", content: [
        { type: "text", text: "look" },
        { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
      ] }],
    });
    expect(JSON.stringify(out), "image dropped").toContain("AAAA");
  });

  it("marks unsupported images in place, including image-only turns, without exposing bytes or URLs", () => {
    const out = O2C({ messages: [
      { role: "user", content: [
        { type: "text", text: "before" },
        { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
        { type: "text", text: "after" },
      ] },
      { role: "user", content: [{ type: "image_url", image_url: { url: "https://example.invalid/photo.png" } }] },
    ] });
    const marker = "[image omitted: Cursor chat does not support image input]";
    expect(out.messages).toEqual([
      { role: "user", content: `before\n${marker}\nafter` },
      { role: "user", content: marker },
    ]);
  });

  it.each([
    [{ max_tokens: 200 }, 200],
    [{ max_completion_tokens: 80, max_tokens: 200 }, 80],
    [{ max_output_tokens: 42 }, 42],
    [{ max_tokens: 1.5 }, DEFAULT_MIN_TOKENS],
    [{}, DEFAULT_MIN_TOKENS],
  ])("normalizes the client output budget %j to max_tokens", (budget, expected) => {
    const out = O2C({ ...budget, messages: [{ role: "user", content: "hi" }] });
    expect(out.max_tokens).toBe(expected);
    expect(out).not.toHaveProperty("max_completion_tokens");
    expect(out).not.toHaveProperty("max_output_tokens");
  });
});

describe("OpenAI → CommandCode", () => {
  it("malformed tool arguments are not silently emptied", () => {
    const out = O2CC({
      messages: [
        { role: "user", content: "go" },
        { role: "assistant", content: "", tool_calls: [
          { id: "c1", type: "function", function: { name: "f", arguments: "{bad" } },
        ] },
        { role: "tool", tool_call_id: "c1", content: "r" },
      ],
    });
    const asst = out.params.messages.find((m) => m.role === "assistant");
    const call = asst.content.find((b) => b.type === "tool-call");
    expect(Object.keys(call.input).length, "arguments preserved").toBeGreaterThan(0);
  });

  it("image content is preserved as native CommandCode image blocks", () => {
    const out = O2CC({
      messages: [{ role: "user", content: [
        { type: "text", text: "look" },
        { type: "image_url", image_url: { url: "data:image/png;base64,BBBB" } },
      ] }],
    });
    expect(JSON.stringify(out)).toContain("BBBB");
    expect(JSON.stringify(out)).not.toContain("[image omitted]");
    expect(out.params.messages[0].content).toEqual([
      { type: "text", text: "look" },
      { type: "image", image: "data:image/png;base64,BBBB", mimeType: "image/png", mediaType: "image/png" },
    ]);
  });
});
