// Only the current user message is a query. Never walk backwards through a
// tool continuation, assistant prefill, empty message or image-only turn.
import { isLocalRequest } from "@/dashboardGuard.js";
import { selectAutoSkills } from "@/lib/autoSkills.js";
import { OPENAI_BLOCK, RESPONSES_ITEM, ROLE } from "open-sse/translator/schema/index.js";
import { processMachineRules } from "open-sse/utils/agentsMdRule.js";

function userContent(body) {
  if (Array.isArray(body.messages)) {
    const message = body.messages.at(-1);
    return message?.role === ROLE.USER ? message.content : null;
  }
  if (typeof body.input === "string") return body.input;
  if (Array.isArray(body.input)) {
    const item = body.input.at(-1);
    return item?.role === ROLE.USER && (!item.type || item.type === RESPONSES_ITEM.MESSAGE) ? item.content : null;
  }
  const contents = body.request?.contents ?? body.contents;
  const turn = Array.isArray(contents) && contents.at(-1);
  // Gemini permits an omitted user role.
  return turn && (turn.role ?? ROLE.USER) === ROLE.USER ? turn.parts : null;
}

function textPart(part) {
  if (typeof part === "string") return part;
  if (part?.thought || part?.functionCall || part?.functionResponse) return "";
  if (part?.type && part.type !== OPENAI_BLOCK.TEXT && part.type !== RESPONSES_ITEM.INPUT_TEXT) return "";
  return typeof part?.text === "string" ? part.text : "";
}

// Some clients put their own metadata inside user text. Strip it before
// considering USER_REQUEST, even when a reminder contains an example envelope.
const CONTEXT = /<(system(?:[-_](?:message|reminder))?|environment_context|turn_aborted|ide_opened_file|ide_selection|instructions|user_rules|tool_result)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
const USER_REQUEST = /<user_request\s*>([\s\S]*?)<\/user_request\s*>/gi;

export function autoSkillQuery(body) {
  const content = userContent(body);
  if (content == null) return "";
  // Apply the same machine-file and rule recognition as chatCore to a scratch
  // field, not the client request. Dedicated labels consume only their own part.
  const scratch = { system: (Array.isArray(content) ? content : [content]).map(textPart) };
  processMachineRules(scratch, true);
  const text = (scratch.system || []).join("\n").replace(CONTEXT, "").trim();
  const requests = [...text.matchAll(USER_REQUEST)];
  return requests.length ? requests.at(-1)[1].trim() : text;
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
