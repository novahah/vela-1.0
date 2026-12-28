import { FORMATS } from "../translator/formats.js";
import { CLAUDE_BLOCK, OPENAI_BLOCK, RESPONSES_ITEM } from "../translator/schema/blocks.js";
import { ROLE } from "../translator/schema/roles.js";
import { injectCustomPrompt } from "./customPrompt.js";

// Kiro folds instructions into a user turn. Only deduplicate our own write,
// never a matching paragraph supplied by the user. Nothing extra goes on wire.
const kiroWrites = new WeakMap();

function attachKiro(state, text) {
  const first = state?.history?.find(item => item?.userInputMessage) ?? state?.currentMessage;
  const message = first?.userInputMessage;
  if (typeof message?.content !== "string") return false;
  const previous = kiroWrites.get(message);
  if (previous?.text === text && previous.content === message.content) return true;
  const content = message.content ? `${message.content}\n\n${text}` : text;
  message.content = content;
  if (message.content !== content) return false;
  kiroWrites.set(message, { text, content });
  return true;
}

function isRecord(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

// The shared injector is best-effort and sniffs multiple wire shapes. Expose
// only the destination for this transport, then check the actual instruction.
export function attachRuler(body, format, text) {
  if (!text) return true;
  try {
    if (!isRecord(body) || typeof text !== "string" || !text.trim()) return false;
    if (format === FORMATS.KIRO) return attachKiro(body.conversationState, text);

    const includes = value => typeof value === "string" && `\n\n${value}\n\n`.includes(`\n\n${text}\n\n`);
    const matches = (value, type) => Array.isArray(value)
      ? value.some(part => part?.type === type && includes(part.text)) : includes(value);
    const append = (target, key) => {
      const current = target[key];
      if (current != null && typeof current !== "string") return false;
      if (!includes(current)) target[key] = current ? `${current}\n\n${text}` : text;
      return includes(target[key]);
    };

    if (format === FORMATS.COMMANDCODE) {
      return isRecord(body.params) && append(body.params, "system");
    }
    if (format === FORMATS.CLAUDE) {
      if (!Array.isArray(body.system)) return append(body, "system");
      if (matches(body.system, CLAUDE_BLOCK.TEXT)) return true;
      injectCustomPrompt({ system: body.system }, format, text);
      return matches(body.system, CLAUDE_BLOCK.TEXT);
    }
    if ([FORMATS.GEMINI, FORMATS.VERTEX, FORMATS.GEMINI_CLI, FORMATS.ANTIGRAVITY].includes(format)) {
      const wrapped = format === FORMATS.ANTIGRAVITY || (format === FORMATS.GEMINI_CLI && body.request != null);
      const target = wrapped ? body.request : body;
      if (!isRecord(target)) return false;
      const snake = Object.hasOwn(target, "system_instruction");
      if (snake && target.systemInstruction != null) return false;
      const key = snake ? "system_instruction" : "systemInstruction";
      if (target[key] != null && !Array.isArray(target[key].parts)) return false;
      const hasRule = () => !!target[key]?.parts?.some(part => !part?.thought && includes(part?.text));
      if (hasRule()) return true;
      injectCustomPrompt({ request: target }, format, text);
      return hasRule();
    }

    const responses = [FORMATS.OPENAI_RESPONSES, FORMATS.OPENAI_RESPONSE, FORMATS.CODEX].includes(format);
    // Native Responses Lite clears top-level instructions in the final Codex
    // transform. Keep its tool prefix first and put the rule in a typed turn.
    const isTools = item => item?.type === RESPONSES_ITEM.ADDITIONAL_TOOLS;
    const lite = responses && Array.isArray(body.input) && body.input.some(isTools);
    if (responses && !lite && (typeof body.input === "string" || body.instructions != null)) {
      return append(body, "instructions");
    }
    const native = format === FORMATS.CURSOR || format === FORMATS.OLLAMA;
    if (!responses && !native && format !== FORMATS.OPENAI) return false;
    const key = responses ? "input" : "messages";
    const messages = body[key];
    if (!Array.isArray(messages)) return false;
    const isInstruction = item => (item?.type === RESPONSES_ITEM.MESSAGE || (!responses && item?.type == null)) &&
      (item?.role === ROLE.SYSTEM || (!native && item?.role === ROLE.DEVELOPER));
    if (lite && !messages.some(isInstruction)) {
      let index = 0;
      while (isTools(messages[index])) index++;
      messages.splice(index, 0, {
        type: RESPONSES_ITEM.MESSAGE, role: ROLE.DEVELOPER,
        content: [{ type: RESPONSES_ITEM.INPUT_TEXT, text }],
      });
    } else if (native) {
      // Native Cursor and Ollama use system, not OpenAI's developer alias.
      const system = messages.find(isInstruction);
      if (system) injectCustomPrompt({ messages: [system] }, format, text);
      else messages.unshift({ role: ROLE.SYSTEM, content: text });
    } else {
      injectCustomPrompt({ [key]: messages }, format, text);
    }
    return body[key].some(item => isInstruction(item) &&
      (format !== FORMATS.OLLAMA || typeof item.content === "string") &&
      matches(item.content, responses ? RESPONSES_ITEM.INPUT_TEXT : OPENAI_BLOCK.TEXT));
  } catch {
    // Read-only bodies and throwing getters/setters cannot confirm delivery.
    return false;
  }
}
