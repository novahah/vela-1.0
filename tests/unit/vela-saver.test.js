import { describe, expect, it } from "vitest";
import { compactToolHistory } from "open-sse/rtk/toolHistory.js";

const all = { dedup: true, blanks: true, limit: true };
const noise = "[INFO] start\n[INFO] start\n\n\n  end\n";
const compact = "[INFO] start\n\n  end\n";
const tool = (id, content = noise) => ({ role: "tool", tool_call_id: id, content });
const recent = [tool("two"), tool("three")];
function history(content = noise, name = "Bash", flags = {}) {
  return { messages: [
    { role: "system", content: noise }, { role: "user", content: noise },
    { role: "assistant", content: noise, tool_calls: [{ id: "one", function: { name, arguments: "{}" } }] },
    { ...tool("one", content), ...flags }, ...recent,
  ] };
}

describe("opt-in tool history saver", () => {
  it("does not touch requests by default or with only two results", () => {
    const body = history();
    expect(compactToolHistory(body)).toBe(body);
    expect(compactToolHistory(body, {})).toBe(body);
    body.messages.pop();
    expect(compactToolHistory(body, all)).toBe(body);
  });
  it.each([
    [{ dedup: true }, "[INFO] start\n\n\n  end\n"],
    [{ blanks: true }, "[INFO] start\n[INFO] start\n\n  end\n"],
    [all, compact],
  ])("applies %j only to the old output, without mutating retry input", (options, expected) => {
    const body = history();
    const changed = compactToolHistory(body, options);
    expect(changed).toEqual(history(expected));
    expect(body).toEqual(history());
    expect(compactToolHistory(changed, options)).toBe(changed);
  });
  it("keeps both ends, does not split surrogate pairs, and bounds the marker too", () => {
    const text = "head" + "😀".repeat(9000) + "tail";
    const saved = compactToolHistory(history(text), { limit: true }).messages[3].content;
    expect(saved).toMatch(/^head.*lược bớt.*tail$/s);
    expect(saved.length).toBeLessThanOrEqual(12000);
    expect(saved.isWellFormed()).toBe(true);
  });
  it.each([
    [noise, "read_file"], [noise, "unknown"], [noise, "Bash", { status: "error" }],
    [noise, "Bash", { exit_code: 1 }], [noise, "Bash", { is_error: true }],
    [noise + "Traceback (most recent call last)"], [noise + "Process exited with code 2"],
    ["x".repeat(9000) + "Lỗi" + "y".repeat(9000)], ["[\n  1,\n  1,\n  2\n]"],
    [[{ type: "text", text: noise }, { type: "image", data: "xyz" }]],
  ])("preserves protected output %#", (content, name, flags) => {
    const body = history(content, name, flags);
    expect(compactToolHistory(body, all)).toBe(body);
  });
  it("counts Claude tool results within a mixed user turn, preserving error and text siblings", () => {
    const ids = ["a", "b", "c", "d"];
    const body = { messages: [
      { role: "assistant", content: ids.map(id => ({ type: "tool_use", name: "Grep", id })) },
      { role: "user", content: [{ type: "text", text: noise }, ...ids.map(id => ({
        type: "tool_result", tool_use_id: id, is_error: id === "b",
        content: [{ type: "text", text: noise, extra: 1 }],
      }))] },
    ] };
    const expected = structuredClone(body);
    expected.messages[1].content[1].content[0].text = compact;
    expect(compactToolHistory(body, all)).toEqual(expected);
    expect(body.messages[1].content[1].content[0].text).toBe(noise);
  });
  it("handles Responses outputs but never changes instructions or role-bearing input", () => {
    const body = { instructions: noise, input: [
      { type: "function_call", call_id: "one", name: "exec_command" },
      { type: "function_call_output", call_id: "one", output: noise },
      { type: "function_call_output", role: "user", call_id: "one", output: noise },
      ...recent.map(t => ({ type: "function_call_output", call_id: t.tool_call_id, output: noise })),
    ] };
    const expected = structuredClone(body);
    expected.input[1].output = compact;
    expect(compactToolHistory(body, all)).toEqual(expected);
  });
});
