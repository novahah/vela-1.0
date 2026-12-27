import { CLAUDE_BLOCK, RESPONSES_ITEM, ROLE } from "../translator/schema/index.js";
import { RAW_CAP } from "./constants.js";

const KEEP_RECENT = 2;
const TEXT_LIMIT = 12_000;
const OMITTED = "\n[… đã lược bớt phần giữa …]\n";
// Unknown tools can return file contents that must match exactly for a later edit.
const LOG_TOOLS = new Set([
  "bash", "shell", "terminal", "run_command", "run_terminal_cmd", "exec_command",
  "execute_command", "run_shell_command", "powershell", "grep", "glob", "search", "list_dir", "ls",
]);
const DIAGNOSTIC = /error|exception|traceback|fatal|panic|\bfail(?:ed|ure|ures)?\b|denied|not found|timed? out|timeout|lỗi|thất bại|exit(?:ed with)?(?: code| status)?[:= ]+-?[1-9]/i;
const STRUCTURED = /^[ \t]*(?:\[(?![A-Z]+\])|[{<])|\x60{3}|^(?:diff --git |@@ |--- |\+\+\+ )/m;

function protectedResult(item) {
  return item.is_error || item.isError || item.error || item.success === false ||
    (item.status != null && !["success", "completed", "ok"].includes(item.status)) ||
    (item.exit_code ?? item.exitCode ?? 0) !== 0;
}

function compactText(text, options) {
  if (typeof text !== "string" || text.length > RAW_CAP || !text.trim() ||
      DIAGNOSTIC.test(text) || STRUCTURED.test(text) || text.includes(OMITTED)) return text;
  let output = text;
  if ((options.blanks || options.dedup) && text.includes("\n")) {
    // Retain original indentation, line endings and final newline.
    const lines = text.split("\n");
    let write = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const prev = lines[write - 1];
      if (write && !(i === lines.length - 1 && line === "")) {
        if (line.trim() ? options.dedup && line === prev : options.blanks && !prev.trim()) continue;
      }
      lines[write++] = line;
    }
    lines.length = write;
    output = lines.join("\n");
  }
  if (options.limit && output.length > TEXT_LIMIT) {
    const side = Math.floor((TEXT_LIMIT - OMITTED.length) / 2);
    // Cut toward the outside so a surrogate pair is never split.
    const head = output.slice(0, side).replace(/[\uD800-\uDBFF]$/, "");
    const tail = output.slice(-side).replace(/^[\uDC00-\uDFFF]/, "");
    output = head + OMITTED + tail;
  }
  return output.length < text.length ? output : text;
}

function compactResult(result, key, tool, options) {
  if (protectedResult(result) || !LOG_TOOLS.has(tool?.toLowerCase())) return result;
  const content = result[key];
  // Do not rewrite multipart results: another part may contain error details or media.
  if (Array.isArray(content)) {
    const part = content[0];
    if (content.length !== 1 || ![CLAUDE_BLOCK.TEXT, RESPONSES_ITEM.INPUT_TEXT].includes(part?.type) || protectedResult(part)) return result;
    const text = compactText(part.text, options);
    return text === part.text ? result : { ...result, [key]: [{ ...part, text }] };
  }
  const text = compactText(content, options);
  return text === content ? result : { ...result, [key]: text };
}

// Copy on write: retries and fallback routes must still see the original history.
export function compactToolHistory(body, options) {
  if (!options || !(options.dedup || options.blanks || options.limit)) return body;
  try {
    const key = Array.isArray(body?.messages) ? "messages" : "input";
    const items = body?.[key];
    if (!Array.isArray(items)) return body;
    const names = new Map();
    let remaining = 0;
    for (const item of items) {
      if (item?.role === ROLE.ASSISTANT) {
        if (Array.isArray(item.tool_calls)) {
          for (const call of item.tool_calls) if (call?.id) names.set(call.id, call.function?.name);
        }
        if (Array.isArray(item.content)) {
          for (const block of item.content) {
            if (block?.type === CLAUDE_BLOCK.TOOL_USE && block.id) names.set(block.id, block.name);
          }
        }
      } else if (item?.role === ROLE.TOOL) remaining++;
      else if (item?.role === ROLE.USER && Array.isArray(item.content)) {
        for (const block of item.content) if (block?.type === CLAUDE_BLOCK.TOOL_RESULT) remaining++;
      } else if (key === "input" && !item?.role) {
        if (item?.type === RESPONSES_ITEM.FUNCTION_CALL && item.call_id) names.set(item.call_id, item.name);
        if (item?.type === RESPONSES_ITEM.FUNCTION_CALL_OUTPUT) remaining++;
      }
    }
    if (remaining <= KEEP_RECENT) return body;
    const next = items.map(item => {
      if (remaining <= KEEP_RECENT) return item;
      if (item?.role === ROLE.TOOL) {
        remaining--;
        return compactResult(item, "content", names.get(item.tool_call_id) ?? item.name, options);
      }
      if (key === "input" && !item?.role && item?.type === RESPONSES_ITEM.FUNCTION_CALL_OUTPUT) {
        remaining--;
        return compactResult(item, "output", names.get(item.call_id), options);
      }
      if (item?.role !== ROLE.USER || !Array.isArray(item.content)) return item;
      const content = item.content.map(block => {
        if (block?.type !== CLAUDE_BLOCK.TOOL_RESULT) return block;
        if (remaining-- <= KEEP_RECENT || protectedResult(item)) return block;
        return compactResult(block, "content", names.get(block.tool_use_id), options);
      });
      return content.some((block, i) => block !== item.content[i]) ? { ...item, content } : item;
    });
    return next.some((item, i) => item !== items[i]) ? { ...body, [key]: next } : body;
  } catch {
    return body;
  }
}
