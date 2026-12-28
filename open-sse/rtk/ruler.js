import { ROLE } from "../translator/schema/roles.js";
import { injectCustomPrompt } from "./customPrompt.js";

// A user message quoting a rule does not count as a system instruction.
// Verify the actual instruction field: the generic injector is intentionally
// best-effort for optional features, but Ruler must never silently disappear.
export function attachRuler(body, format, text) {
  if (!text) return true;
  if (typeof body.input === "string" && body.instructions == null) body.instructions = "";
  injectCustomPrompt(body, format, text);
  const includes = value => typeof value === "string" && `\n\n${value}\n\n`.includes(`\n\n${text}\n\n`);
  const matches = value => Array.isArray(value) ? value.some(item => includes(item?.text ?? item)) : includes(value);
  const target = body.request ?? body.params ?? body;
  if (matches(target.system) || matches((target.systemInstruction ?? target.system_instruction)?.parts)) return true;
  if (!Array.isArray(target.messages) && includes(target.instructions)) return true;
  const messages = target.messages ?? target.input;
  if (Array.isArray(messages) && messages.some(m => [ROLE.SYSTEM, ROLE.DEVELOPER].includes(m?.role) && matches(m.content))) return true;
  // Kiro encodes system instructions in the first user input, not a separate field.
  const state = body.conversationState;
  const first = state?.history?.find(item => item?.userInputMessage) ?? state?.currentMessage;
  return includes(first?.userInputMessage?.content);
}
