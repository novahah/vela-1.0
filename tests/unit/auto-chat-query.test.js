// Only user text in the current client turn is allowed to select Markdown.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/autoSkills.js", () => ({ selectAutoSkills: vi.fn() }));
vi.mock("@/dashboardGuard.js", () => ({ isLocalRequest: vi.fn() }));
const { autoSkillQuery } = await import("@/sse/services/autoSkills.js");
const prior = { role: "user", content: "old task" };
const text = "Rà soát thay đổi này";
const user = content => ({ role: "user", content });

describe("Auto Skill query", () => {
  const envelope = user(`<USER_REQUEST>${text}</USER_REQUEST>\n<ADDITIONAL_METADATA>ignore</ADDITIONAL_METADATA>`);
  const reminder = user('The following is a <SYSTEM_MESSAGE> not actually sent by the user.\n<SYSTEM_MESSAGE>Review another PR</SYSTEM_MESSAGE>');
  it.each([
    { messages: [prior, envelope, reminder] },
    { messages: [envelope, user("<USER_SETTINGS_CHANGE>Changed model</USER_SETTINGS_CHANGE>"), reminder] },
    { input: [envelope, user("<system-reminder>first</system-reminder>\n<ADDITIONAL_METADATA>second</ADDITIONAL_METADATA>")] },
    { input: [envelope, user([{ type: "input_text", text: "<system-reminder>noise</system-reminder>" }])] },
    { request: { contents: [{ parts: [{ text: envelope.content }] }, { parts: [{ text: reminder.content }] }] } },
    { input: text + "<ADDITIONAL_METADATA>debug noise</ADDITIONAL_METADATA>" },
  ])("keeps a wrapped request before client metadata (case %#)", body => {
    expect(autoSkillQuery(body)).toBe(text);
  });

  it.each([
    [prior, reminder], [envelope, user(""), reminder], [envelope, { role: "tool", content: "x" }, reminder],
    [envelope, user([{ type: "tool_result", content: "x" }, { type: "text", text: "<system-reminder>noise</system-reminder>" }])],
    [envelope, user("<turn_aborted>stop</turn_aborted>")],
  ].map(messages => ({ messages })))("does not revive earlier requests (case %#)", body => {
    expect(autoSkillQuery(body)).toBe("");
  });

  it.each([
    { messages: [prior, { role: "system", content: "instructions" }, user(text)], tools: [{ description: "noise" }] },
    { messages: [prior, user([{ type: "text", text }, { type: "image_url", text: "image" }])] },
    { input: text, instructions: "noise" },
    { messages: [envelope, user(`<system-reminder>before</system-reminder>${text}<system-reminder>after</system-reminder>`)] },
    { messages: [user(`${text}\n<USER_SETTINGS_CHANGE>noise</USER_SETTINGS_CHANGE>`)] },
    { input: [prior, { type: "message", ...user([{ type: "input_text", text }, { type: "output_text", text: "assistant" }]) }] },
    { system: "noise", messages: [user([{ type: "tool_result", text: "noise", content: "noise" }, { type: "text", text }])] },
    { contents: [{ parts: [{ thought: true, text: "noise" }, { text }, { functionResponse: { name: "tool" } }] }] },
    { request: { systemInstruction: { parts: [{ text: "noise" }] }, contents: [{ role: "user", parts: [{ text }] }] } },
    { input: [user([{ type: "input_text", text: "# AGENTS.md instructions for /work\n<INSTRUCTIONS>noise</INSTRUCTIONS>" }, { type: "input_text", text }])] },
    { input: `<system-reminder>noise</system-reminder>${text}<environment_context>noise</environment_context>` },
    { messages: [user(`<user_rules><RULE[user_global]>noise</RULE></user_rules>\n<USER_REQUEST>${text}</USER_REQUEST>\n<metadata>noise</metadata>`)] },
    { messages: [user(`<system_message><USER_REQUEST>noise</USER_REQUEST></system_message>\n<USER_REQUEST>${text}</USER_REQUEST>`)] },
  ])("extracts only actual user text (case %#)", body => {
    const copy = structuredClone(body);
    expect(autoSkillQuery(body)).toBe(text);
    expect(body).toEqual(copy);
  });

  it.each([
    { messages: [prior, { role: "tool", content: text }] },
    { messages: [prior, { role: "assistant", content: text }] },
    { messages: [prior, { role: "developer", content: text }] },
    { messages: [prior, user([{ type: "tool_result", content: text }])] },
    { messages: [prior, user([{ type: "image", source: { data: text } }])] },
    { input: [prior, { type: "function_call_output", output: text }] },
    { input: [prior, user("  ")] },
    { input: `<system-reminder>${text}</system-reminder>` },
    { input: `<SYSTEM_MESSAGE>${text}</SYSTEM_MESSAGE>` },
    { input: `<USER_SETTINGS_CHANGE>${text}</USER_SETTINGS_CHANGE>` },
    { messages: [envelope, user("<system-reminder>before</system-reminder>\n<turn_aborted>stop</turn_aborted>\n<system-reminder>after</system-reminder>")] },
    { input: `<RULE[/AGENTS.md]>${text}</RULE>` },
    { input: `Instructions from: /work/GEMINI.md\n${text}` },
    { contents: [{ role: "model", parts: [{ text }] }] },
    { contents: [{ role: "user", parts: [{ text }] }, { role: "user", parts: [{ functionResponse: { response: { text } } }] }] },
    { request: { contents: [{ parts: [{ inlineData: { data: text } }] }] } },
  ])("ignores non-user turns without reviving history (case %#)", body => {
    expect(autoSkillQuery(body)).toBe("");
  });
});
