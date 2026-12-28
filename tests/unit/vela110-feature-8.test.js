import { describe, expect, it } from "vitest";
import { attachRuler } from "open-sse/rtk/ruler.js";
import { FORMATS } from "open-sse/translator/formats.js";

const rule = "# Ruler\n\n- Keep this paragraph.\n\n- Keep this one too.";
const user = { role: "user", content: rule };
const decoy = { role: "system", content: rule };
const quoted = () => ({ userInputMessage: { content: rule } });

function attachTwice(body, format) {
  expect(attachRuler(body, format, rule)).toBe(true);
  const once = structuredClone(body);
  expect(attachRuler(body, format, rule)).toBe(true);
  expect(body).toEqual(once);
}

describe("Ruler checks the final transport's instruction field", () => {
  it.each([
    [FORMATS.OPENAI, { messages: Object.freeze([user]), system: rule }],
    [FORMATS.OPENAI, { messages: Object.freeze([user]), request: { instructions: rule } }],
    [FORMATS.OPENAI, { messages: Object.freeze([user]), conversationState: { currentMessage: quoted() } }],
    [FORMATS.OPENAI, { messages: [{ role: "developer", content: [{ type: "image_url", text: rule }] }] }],
    [FORMATS.CLAUDE, Object.freeze({ messages: [decoy], instructions: rule })],
    [FORMATS.CLAUDE, { system: Object.freeze([{ type: "thinking", text: rule }]) }],
    [FORMATS.COMMANDCODE, { params: Object.freeze({ messages: [decoy] }), system: rule }],
    [FORMATS.GEMINI, Object.freeze({ contents: [], request: { systemInstruction: { parts: [{ text: rule }] } } })],
    [FORMATS.ANTIGRAVITY, { request: Object.freeze({ contents: [], system: rule }) }],
    [FORMATS.OPENAI_RESPONSES, Object.freeze({ input: rule })],
    [FORMATS.OPENAI_RESPONSES, { input: Object.freeze([{ type: "function_call_output", ...decoy }]) }],
    [FORMATS.CODEX, { input: [{ type: "message", role: "system", content: [{ type: "output_text", text: rule }] }] }],
    [FORMATS.KIRO, { conversationState: { currentMessage: { userInputMessage: Object.freeze({ content: rule }) } } }],
    [FORMATS.GEMINI_CLI, { request: { contents: [], systemInstruction: { parts: [{ thought: true, text: rule }] } } }],
    [FORMATS.CLAUDE, { system: Object.freeze([rule]) }],
    [FORMATS.COMMANDCODE, { messages: [user], system: rule }],
    [FORMATS.ANTIGRAVITY, { contents: [], systemInstruction: { parts: [{ text: rule }] } }],
    [FORMATS.OPENAI_RESPONSES, { input: Object.freeze([{ role: "developer", content: rule }]) }],
    [FORMATS.OPENAI, { messages: [{ type: "function_call_output", ...decoy }] }],
    [FORMATS.GEMINI, { systemInstruction: { parts: [] }, system_instruction: { parts: [{ text: rule }] } }],
    [FORMATS.OPENAI, { instructions: rule }],
    [FORMATS.OPENAI, { get messages() { throw new TypeError("read-only fixture"); } }],
    ["unknown", { system: rule, instructions: rule }],
    [FORMATS.OPENAI, null],
  ])("fails closed for %s when no real instruction can be confirmed (%#)", (format, body) => {
    expect(attachRuler(body, format, rule)).toBe(false);
  });

  it.each([FORMATS.OPENAI, FORMATS.CURSOR, FORMATS.OLLAMA])("uses only %s messages despite foreign wrappers", format => {
    const body = { messages: [user], instructions: "metadata", conversationState: { currentMessage: quoted() } };
    attachTwice(body, format);
    expect(body.messages).toEqual([decoy, user]);
    expect(body.instructions).toBe("metadata");
    expect(body.conversationState.currentMessage).toEqual(quoted());
  });

  it.each([FORMATS.CURSOR, FORMATS.OLLAMA])("keeps %s developer metadata separate from native system text", format => {
    const developer = { role: "developer", content: rule };
    const body = { messages: [developer, user] };
    attachTwice(body, format);
    expect(body.messages).toEqual([decoy, developer, user]);
  });

  it.each([FORMATS.CURSOR, FORMATS.OLLAMA])("appends to the native %s system string without touching developer content", format => {
    const developer = { role: "developer", content: "base" };
    const body = { messages: [developer, { role: "system", content: "system base" }, user] };
    attachTwice(body, format);
    expect(body.messages).toEqual([developer, { role: "system", content: `system base\n\n${rule}` }, user]);
    expect(developer.content).toBe("base");
  });

  it("preserves chat developer blocks and requires complete Markdown boundaries", () => {
    const base = { type: "text", text: `Quoted: ${rule}` };
    const body = { messages: [{ role: "developer", content: [base] }, user] };
    attachTwice(body, FORMATS.OPENAI);
    expect(body.messages[0]).toEqual({ role: "developer", content: [base, { type: "text", text: rule }] });
  });

  it("leaves stray Chat input metadata untouched", () => {
    const body = { messages: [user], input: "metadata" };
    attachTwice(body, FORMATS.OPENAI);
    expect(body).toEqual({ messages: [decoy, user], input: "metadata" });
  });

  it("appends to existing Responses instructions without altering input", () => {
    const body = { input: [{ type: "message", ...user }], instructions: "base" };
    attachTwice(body, FORMATS.OPENAI_RESPONSES);
    expect(body).toEqual({ input: [{ type: "message", ...user }], instructions: `base\n\n${rule}` });
  });

  it("uses the current Kiro turn if no history user exists and restores a changed turn", () => {
    const message = { content: "current" };
    const body = { conversationState: { history: [], currentMessage: { userInputMessage: message } } };
    attachTwice(body, FORMATS.KIRO);
    expect(message.content).toBe(`current\n\n${rule}`);
    message.content = "replaced";
    attachTwice(body, FORMATS.KIRO);
    expect(message.content).toBe(`replaced\n\n${rule}`);
  });

  it("uses typed Responses input, not stray Chat messages or tool outputs", () => {
    const tool = { type: "function_call_output", output: rule };
    const base = { type: "input_text", text: "base" };
    const body = { messages: [user], input: [tool, { type: "message", role: "developer", content: [base] }] };
    attachTwice(body, FORMATS.OPENAI_RESPONSES);
    expect(body.messages).toEqual([user]);
    expect(body.input).toEqual([tool, { type: "message", role: "developer", content: [base, { type: "input_text", text: rule }] }]);
  });

  it.each([FORMATS.CODEX, FORMATS.OPENAI_RESPONSES, FORMATS.OPENAI_RESPONSE])("preserves %s string input", format => {
    const body = { input: rule };
    attachTwice(body, format);
    expect(body).toEqual({ input: rule, instructions: rule });
  });

  it.each([
    ["gpt-6-luna", "", true], ["gpt-6-luna", "", false],
    ["gpt-6-luna", undefined, true], ["gpt-6-luna", undefined, false],
    ["gpt-6-luna", "native", true], ["gpt-6-luna", "native", false],
    ["gpt-6-astra", "native", true], ["gpt-6-astra", "", false],
  ])("keeps Ruler through the %s final transform (instructions=%j, developer=%s)", async (model, instructions, hasDeveloper) => {
    const { CodexExecutor } = await import("open-sse/executors/codex.js");
    const prefix = { type: "additional_tools", role: "developer", tools: [] };
    const base = { type: "input_text", text: "native developer" };
    const input = [prefix, { ...prefix }];
    if (hasDeveloper) input.push({ type: "message", role: "developer", content: [base] });
    const prompt = { type: "message", role: "user", content: [{ type: "input_text", text: "hello" }] };
    input.push(prompt);
    const body = { model, input, instructions, tools: null };
    attachTwice(body, FORMATS.OPENAI_RESPONSES);
    const wire = new CodexExecutor().transformRequest(model, body, true, {});
    const content = [...(hasDeveloper ? [base] : []), { type: "input_text", text: rule }];
    expect(wire.input).toEqual([prefix, prefix, { type: "message", role: "developer", content }, prompt]);
    expect(wire.instructions || "").not.toContain(rule);
  });

  it("does not verify Lite instructions that the final transform would discard", () => {
    const prefix = { type: "additional_tools", role: "developer", tools: [] };
    const body = { input: Object.freeze([prefix, { type: "message", ...user }]), instructions: rule };
    expect(attachRuler(body, FORMATS.CODEX, rule)).toBe(false);
  });

  it("preserves Claude cache blocks and CommandCode's params wrapper", () => {
    const cache = { type: "text", text: "base", cache_control: { type: "ephemeral" } };
    const claude = { messages: [user], system: [cache], request: {} };
    attachTwice(claude, FORMATS.CLAUDE);
    expect(claude.system).toEqual([{ type: "text", text: rule }, cache]);
    const command = { params: { messages: [user], system: "base" }, request: {} };
    attachTwice(command, FORMATS.COMMANDCODE);
    expect(command.params).toEqual({ messages: [user], system: `base\n\n${rule}` });
  });

  it.each([FORMATS.GEMINI, FORMATS.VERTEX, FORMATS.GEMINI_CLI, FORMATS.ANTIGRAVITY])("preserves %s instruction casing and wrapper", format => {
    const target = { contents: [], system_instruction: { parts: [{ text: "base" }] } };
    const wrapped = [FORMATS.GEMINI_CLI, FORMATS.ANTIGRAVITY].includes(format);
    const body = wrapped ? { request: target } : { ...target, request: {} };
    attachTwice(body, format);
    expect((wrapped ? body.request : body).system_instruction.parts).toEqual([{ text: "base" }, { text: rule }]);
    expect(body.request.systemInstruction).toBeUndefined();
  });

  it("adds a Kiro instruction even when the first user quotes it, without duplicating retries", () => {
    const first = quoted();
    const body = { conversationState: { history: [first], currentMessage: quoted() } };
    attachTwice(body, FORMATS.KIRO);
    expect(first.userInputMessage.content).toBe(`${rule}\n\n${rule}`);
    expect(body.conversationState.currentMessage).toEqual(quoted());
    expect(body.systemPrompt).toBeUndefined();
  });
});
