// open-sse/utils/agentsMdRule.js — client-supplied customizations, never filesystem paths.
import { ROLE } from "../translator/schema/roles.js";
import { OPENAI_BLOCK, RESPONSES_ITEM } from "../translator/schema/blocks.js";

const FILE = String.raw`(?:agen(?:ts?|d)?|gemini|claude)\.md`;
const PATH = String.raw`(?:[^\r\n<>\]]*[/\\])?${FILE}`;
const HEADING = String.raw`#{1,6}[ \t]*${FILE}(?:[ \t:][^\r\n]*)?`;
const FROM = String.raw`(?:instructions? from|contents? of|loaded from|instructions? (?:in|for)|source):?[ \t]+${PATH}(?:[ \t]*[:(][^\r\n]*)?`;
const LABEL = new RegExp(String.raw`^[ \t]*(?:${HEADING}|${FROM}|${FILE} instructions for [^\r\n]+)[ \t]*\r?\n`, "i");
// Delimited machine metadata can share a field with ordinary client instructions.
// Match the outer container first (Antigravity nests global and plugin rules).
const BLOCK = new RegExp([
  String.raw`<user_rules\s*>[\s\S]*?<\/user_rules\s*>`,
  String.raw`<RULE\[([^\]\r\n]+)\]>[\s\S]*?<\/RULE(?:\[\1\])?\s*>`,
  String.raw`(?:${HEADING}|${FROM})[ \t]*\r?\n\s*<instructions\s*>[\s\S]*?<\/instructions\s*>`,
  String.raw`<instructions\b[^>]*\b(?:source|file|path)=["']${PATH}["'][^>]*>[\s\S]*?<\/instructions\s*>`,
  String.raw`<instructions\s*>\s*${PATH}(?=[\s:<])[\s\S]*?<\/instructions\s*>`,
].join("|"), "gi");

function withoutRules(text, system) {
  // Never rewrite quoted examples in a normal user question. User turns may
  // carry a leading metadata envelope, e.g. native Codex project instructions.
  if (!system && !/^\s*(?:<user_rules\b|<RULE\[|<instructions\b|#{1,6}\s*agen|instructions? from:)/i.test(text)) return text;
  const request = text.search(/^[ \t]*<USER_REQUEST\s*>/im);
  const prefix = request < 0 ? text : text.slice(0, request);
  const suffix = request < 0 ? "" : text.slice(request);
  const cleaned = prefix.replace(BLOCK, "");
  // Unwrapped file labels are a whole system/developer text part, not a
  // license to consume a user's question or the rest of a mixed message.
  if (system && LABEL.test(cleaned.trimStart())) return suffix;
  if (cleaned === prefix) return text;
  return (cleaned.trim() ? cleaned : "") + suffix;
}

function isEmpty(value) {
  return value === "" || (Array.isArray(value) && !value.length);
}

function cleanContent(content, system, cleanText) {
  if (typeof content === "string") return cleanText(content, system);
  if (!Array.isArray(content)) return content;
  let changed = false;
  const kept = [];
  for (const part of content) {
    const plain = typeof part === "string";
    const text = plain ? part : part?.text;
    // No filtering inside images, tool results, signed thinking or other data.
    if (typeof text !== "string" || (!plain && (part.thought || (part.type &&
        part.type !== OPENAI_BLOCK.TEXT && part.type !== RESPONSES_ITEM.INPUT_TEXT)))) {
      kept.push(part);
      continue;
    }
    const clean = cleanText(text, system);
    if (clean === text) kept.push(part);
    else {
      changed = true;
      if (clean) kept.push(plain ? clean : { ...part, text: clean });
    }
  }
  return changed ? kept : content;
}

// Only edit the per-attempt copy owned by chatCore. A fallback may need the
// original machine blocks. Keep the transport shape and all non-rule parts.
export function processMachineRules(body, remove = false) {
  return processTextFields(body, remove, withoutRules);
}

// Match only full system/developer blocks delimited as in systemInject.js.
// Never interpret a user quotation or an assistant response as a profile.
export function removeReplayedProfiles(body, profiles) {
  if (!profiles?.length) return;
  const sep = "\n\n";
  processTextFields(body, true, (text, system) => {
    if (!system || !text) return text;
    let padded = sep + text + sep;
    for (const profile of profiles) {
      if (!profile || profile.length > text.length) continue;
      const block = sep + profile + sep;
      while (padded.includes(block)) padded = padded.replaceAll(block, sep);
    }
    return padded.slice(sep.length, -sep.length);
  });
}

function processTextFields(body, remove, cleanText) {
  if (!body || typeof body !== "object") return false;
  let found = false;
  function field(owner, key, system = true) {
    const original = owner[key];
    const clean = cleanContent(original, system, cleanText);
    if (clean === original) return false;
    found = true;
    if (remove) owner[key] = clean;
    return true;
  }
  function messages(owner, key, defaultRole) {
    const list = owner[key];
    if (!Array.isArray(list)) return;
    const kept = [];
    for (const item of list) {
      if (!item || typeof item !== "object") { kept.push(item); continue; }
      const role = item.role ?? defaultRole;
      const system = role === ROLE.SYSTEM || role === ROLE.DEVELOPER;
      const prop = item.content != null ? "content" : "parts";
      if ((system || role === ROLE.USER) && field(item, prop, system) && remove &&
          isEmpty(item[prop]) && !item.tool_calls?.length) continue;
      kept.push(item);
    }
    if (remove && kept.length !== list.length) owner[key] = kept;
  }
  field(body, "instructions");
  if (field(body, "system") && remove && isEmpty(body.system)) delete body.system;
  messages(body, "messages");
  if (typeof body.input === "string") field(body, "input", false);
  else messages(body, "input");
  const gemini = body.request ?? body;
  for (const name of ["systemInstruction", "system_instruction"]) {
    const instruction = gemini[name];
    if (!instruction) continue;
    if (instruction.parts) field(instruction, "parts");
    else field(gemini, name);
  }
  messages(gemini, "contents", ROLE.USER);
  return found;
}
