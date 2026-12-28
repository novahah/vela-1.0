// OpenAI → Kiro (AWS CodeWhisperer) request translation.
import { describe, it, expect, vi } from "vitest";
import { prefetchRemoteImages } from "../../open-sse/translator/concerns/prefetch.js";
import { fetchImageAsBase64 } from "../../open-sse/translator/concerns/image.js";

vi.mock("../../open-sse/translator/concerns/image.js", async original => ({
  ...(await original()), fetchImageAsBase64: vi.fn(),
}));
import "./registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { DEFAULT_MIN_TOKENS } from "../../open-sse/config/runtimeConfig.js";

const O2K = (body) => translateRequest(FORMATS.OPENAI, FORMATS.KIRO, "m", body, true, null, "kiro");
const R2K = (model, body) => translateRequest(
  FORMATS.OPENAI_RESPONSES,
  FORMATS.KIRO,
  model,
  body,
  true,
  null,
  "kiro"
);

describe("OpenAI → Kiro", () => {
  it.each([
    ["high", "gpt-5.6-sol"],
    ["medium", "gpt-5.6-terra"],
    ["low", "gpt-5.6-luna"],
  ])("preserves Responses reasoning.effort %s through the full Kiro route", (effort, model) => {
    const out = R2K(model, {
      input: "Use the requested effort",
      reasoning: { effort },
    });

    expect(out.additionalModelRequestFields).toEqual({
      reasoning: { effort },
    });
    expect(out.systemPrompt || "").not.toContain("<thinking_mode>");
    expect(out.systemPrompt || "").not.toContain("<max_thinking_length>");
  });

  // openai-to-kiro.js — safeJSONParse guards bad tool-call JSON (fixed in PR #1582)
  it("malformed tool arguments do not throw the whole request", () => {
    expect(() =>
      O2K({
        messages: [
          { role: "user", content: "go" },
          { role: "assistant", content: "", tool_calls: [
            { id: "c1", type: "function", function: { name: "f", arguments: "{not json" } },
          ] },
          { role: "tool", tool_call_id: "c1", content: "r" },
        ],
      })
    ).not.toThrow();
  });

  it.each([
    [{ max_tokens: 100 }, 100],
    [{ max_completion_tokens: 80, max_tokens: 100 }, 80],
    [{ max_output_tokens: 42 }, 42],
    [{ max_completion_tokens: -1, max_tokens: 50 }, 50],
    [{ max_tokens: 0 }, DEFAULT_MIN_TOKENS],
    [{}, DEFAULT_MIN_TOKENS],
  ])("maps the client output budget %j to inferenceConfig", (budget, expected) => {
    const out = O2K({ ...budget, temperature: 0, top_p: 0.5, messages: [{ role: "user", content: "hi" }] });
    expect(out.inferenceConfig).toEqual({ maxTokens: expected, temperature: 0, topP: 0.5 });
  });

  it("keeps inline images as native bytes and unfetched URLs as explicit references", () => {
    const out = O2K({
      messages: [{ role: "user", content: [
        { type: "text", text: "compare" },
        { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
        { type: "image_url", image_url: "data:image/jpeg;base64,BBBB" },
        { type: "image_url", image_url: { url: "https://example.invalid/photo.png" } },
      ] }],
    });
    const user = out.conversationState.currentMessage.userInputMessage;
    expect(user.images).toEqual([
      { format: "png", source: { bytes: "AAAA" } },
      { format: "jpeg", source: { bytes: "BBBB" } },
    ]);
    expect(user.content).toContain("compare\n[Image: https://example.invalid/photo.png]");
  });

  // chatCore runs this async stage before the synchronous wire translator.
  it.each([FORMATS.OPENAI, FORMATS.OPENAI_RESPONSES])("prefetches remote %s images as Kiro bytes", async source => {
    const url = "https://example.invalid/p.png";
    const body = source === FORMATS.OPENAI
      ? { messages: [{ role: "user", content: [{ type: "image_url", image_url: { url } }] }] }
      : { input: [{ role: "user", content: [{ type: "input_image", image_url: url }] }] };
    fetchImageAsBase64.mockResolvedValueOnce({ mimeType: "image/png", url: "data:image/png;base64,QUJD" });
    expect(await prefetchRemoteImages(body, source, FORMATS.KIRO)).toBe(1);
    expect(fetchImageAsBase64).toHaveBeenLastCalledWith(url, {});
    const out = translateRequest(source, FORMATS.KIRO, "m", body, true, null, "kiro");
    const user = out.conversationState.currentMessage.userInputMessage;
    expect(user.images).toEqual([{ format: "png", source: { bytes: "QUJD" } }]);
    expect(user.content).not.toContain("[Image:");
    expect(user.content).not.toContain(url);
  });
});
