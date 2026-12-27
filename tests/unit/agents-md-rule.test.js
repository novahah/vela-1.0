// tests/unit/agents-md-rule.test.js — machine envelopes only; no network or workspace access.
import { describe, expect, it } from "vitest";
import { processMachineRules, removeReplayedProfiles } from "open-sse/utils/agentsMdRule.js";

const local = "<user_rules><RULE[user_global]>local</RULE[user_global]><RULE[/plugin/AGENTS.md]>plugin</RULE[/plugin/AGENTS.md]></user_rules>";
const question = "<USER_REQUEST>Explain AGENTS.md and <RULE[user_global]>examples</RULE[user_global]></USER_REQUEST>";

describe("machine rule filtering", () => {
  it.each([
    "<RULE[user_global]>global</RULE[user_global]>",
    "<RULE[/work/AGENTS.md]>workspace</RULE>",
    "<RULE[/plugins/s/rules/AGENTS.md]>plugin</RULE[/plugins/s/rules/AGENTS.md]>",
    "<instructions source=\"C:\\repo\\AGENT.md\">Windows</instructions>",
    "<instructions>/repo/agen.md\nrule</instructions>",
    "# AGENTS.md instructions for /work\r\n<INSTRUCTIONS>repo</INSTRUCTIONS>",
    "Instructions from: /repo/AgEn.md\nuse npm",
    "# GEMINI.md\nuse npm",
    "# CLAUDE.md\nuse npm",
    local,
  ])("detects then removes a dedicated machine block: %s", block => {
    const body = { messages: [{ role: "developer", content: block }, { role: "user", content: question }] };
    const snapshot = structuredClone(body);
    expect(processMachineRules(body)).toBe(true);
    expect(body).toEqual(snapshot);
    expect(processMachineRules(body, true)).toBe(true);
    expect(body.messages).toEqual([snapshot.messages[1]]);
    expect(processMachineRules(body, true)).toBe(false);
  });

  it("preserves normal text, tool content, examples, attachments and malformed tags", () => {
    const body = { messages: [
      { role: "system", content: "Instructions from: /repo/agen.md.bak\nNot a rule" },
      { role: "assistant", content: local }, { role: "tool", content: local },
      { role: "user", content: `What does ${local} mean?` },
      { role: "user", content: "# AGENTS.md\nPlease edit this document." },
      { role: "user", content: [{ type: "tool_result", text: local }, { type: "image_url", image_url: { url: "fixture" } }] },
      { role: "developer", content: "<user_rules>missing terminator" },
    ] };
    const snapshot = structuredClone(body);
    expect(processMachineRules(body, true)).toBe(false);
    expect(body).toEqual(snapshot);
  });

  it("keeps a question sharing a text part with machine metadata", () => {
    const body = { input: `${local}\n${question}`, instructions: `Protocol\n${local}\nTools` };
    expect(processMachineRules(body, true)).toBe(true);
    expect(body).toEqual({ input: question, instructions: "Protocol\n\nTools" });
  });

  it("filters Claude blocks without dropping ordinary system or cache metadata", () => {
    const retained = { type: "text", text: "API contract", cache_control: { type: "ephemeral" } };
    const body = { system: [retained, { type: "text", text: local }] };
    expect(processMachineRules(body, true)).toBe(true);
    expect(body.system).toEqual([retained]);
  });

  it("keeps inline data and signed thinking intact in wrapped Gemini requests", () => {
    const retained = [{ inlineData: { data: "aGk=", mimeType: "text/plain" } }, { thought: true, text: local }];
    const body = { request: { system_instruction: { parts: [{ text: local }, { text: "API contract" }] },
      contents: [{ parts: [{ text: local }, ...retained] }] } };
    expect(processMachineRules(body, true)).toBe(true);
    expect(body.request.system_instruction.parts).toEqual([{ text: "API contract" }]);
    expect(body.request.contents[0].parts).toEqual(retained);
  });
});


describe("replayed profile isolation", () => {
  const previous = "old profile\n\n  - a rule";
  it("removes complete Responses instruction blocks without touching quotes or tools", () => {
    const input = [
      { role: "developer", content: [{ type: "input_text", text: previous }] },
      { role: "system", content: `Example: ${previous}` },
      { role: "user", content: previous }, { role: "tool", content: previous },
    ];
    const body = { instructions: `API\n\n${previous}\n\n${previous}\n\nother`, input: structuredClone(input) };
    removeReplayedProfiles(body, [previous]);
    expect(body).toEqual({ instructions: "API\n\nother", input: input.slice(1) });
  });

  it("retains client metadata and ordinary Gemini and Claude content", () => {
    const keep = { text: "client", cache_control: { type: "ephemeral" } };
    const parts = [{ text: previous }, keep];
    const body = { system: parts, request: { systemInstruction: { parts } } };
    removeReplayedProfiles(body, [previous]);
    expect(body.system).toEqual([keep]);
    expect(body.request.systemInstruction.parts).toEqual([keep]);
  });
});
