// Only the current user message is a query. Never walk backwards through a
// tool continuation, assistant prefill, empty message or image-only turn.
import { isLocalRequest } from "@/dashboardGuard.js";
import { selectAutoSkills } from "@/lib/autoSkills.js";
import { OPENAI_BLOCK, RESPONSES_ITEM, ROLE } from "open-sse/translator/schema/index.js";
import { processMachineRules } from "open-sse/utils/agentsMdRule.js";

function textPart(part) {
  if (typeof part === "string") return part;
  if (part?.thought || part?.functionCall || part?.functionResponse) return "";
  if (part?.type && part.type !== OPENAI_BLOCK.TEXT && part.type !== RESPONSES_ITEM.INPUT_TEXT) return "";
  return typeof part?.text === "string" ? part.text : "";
}

// Some clients put their own metadata inside user text. Strip it before
// considering USER_REQUEST, even when a reminder contains an example envelope.
const CONTEXT = /<(system(?:[-_](?:message|reminder))?|additional_metadata|user_settings_change|environment_context|turn_aborted|ide_opened_file|ide_selection|instructions|user_rules|tool_result)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
const USER_REQUEST = /<user_request\s*>([\s\S]*?)<\/user_request\s*>/gi;

// Antigravity can append a separate, user-role session hook after USER_REQUEST.
// Only cross complete metadata envelopes, and only recover a marked request.
const HOOK_PREFIX = /^The following is a <SYSTEM_MESSAGE> not actually sent by the user\.(?: It is provided by the system as important information to pay attention to\.)?\s*/i;
const REMINDER = /^<(system_message|system-reminder|additional_metadata|user_settings_change)\s*>[\s\S]*?<\/\1\s*>/i;

function reminderOnly(part) {
  let text = textPart(part).trim().replace(HOOK_PREFIX, "");
  if (!text) return false;
  // Consume one complete block at a time. Matching from the first opening
  // tag to the last closing tag can swallow a real task between reminders.
  while (text) {
    const match = REMINDER.exec(text);
    if (!match) return false;
    text = text.slice(match[0].length).trimStart();
  }
  return true;
}

export function autoSkillQuery(body) {
  if (!Array.isArray(body.messages) && typeof body.input === "string") return extractQuery(body.input, false);
  const chat = Array.isArray(body.messages);
  const responses = !chat && Array.isArray(body.input);
  const turns = chat ? body.messages : responses ? body.input : body.request?.contents ?? body.contents;
  if (!Array.isArray(turns)) return "";
  const gemini = !chat && !responses;
  for (let i = turns.length - 1; i >= Math.max(0, turns.length - 5); i--) {
    const turn = turns[i];
    if (!turn || (turn.role ?? (gemini ? ROLE.USER : null)) !== ROLE.USER ||
        (responses && turn.type && turn.type !== RESPONSES_ITEM.MESSAGE)) return "";
    const content = gemini ? turn.parts : turn.content;
    const parts = Array.isArray(content) ? content : [content];
    if (parts.length && parts.every(reminderOnly)) continue;
    return extractQuery(content, i !== turns.length - 1);
  }
  return "";
}

function extractQuery(content, requireEnvelope) {
  // Apply the same machine-file and rule recognition as chatCore to a scratch
  // field, not the client request. Dedicated labels consume only their own part.
  const scratch = { system: (Array.isArray(content) ? content : [content]).map(textPart) };
  processMachineRules(scratch, true);
  const text = (scratch.system || []).join("\n").replace(CONTEXT, "").trim();
  const requests = [...text.matchAll(USER_REQUEST)];
  return requests.length ? requests.at(-1)[1].trim() : requireEnvelope ? "" : text;
}

export async function chatAutoSkills(request, body) {
  try {
    // A public API key does not authorize access to the local skill library.
    if (!isLocalRequest(request)) return [];
    const query = autoSkillQuery(body);
    if (!query) return [];
    const selected = await selectAutoSkills(query);
    return [...new Set(selected.map(skill => skill.text).filter(text => typeof text === "string" && text.trim()))];
  } catch {
    // Selection is optional. Neither a storage error nor its payload belongs in chat diagnostics.
    return [];
  }
}
