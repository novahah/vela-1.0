import { register } from "../index.js";
import { FORMATS } from "../formats.js";
import { adjustMaxTokens } from "../formats/maxTokens.js";
import { encodeDataUri } from "../concerns/image.js";
import { ROLE, OPENAI_BLOCK, CLAUDE_BLOCK, RESPONSES_ITEM } from "../schema/index.js";
import { collapseTextParts, stripAnthropicBillingHeader } from "../concerns/message.js";

// Convert Claude request to OpenAI format
export function claudeToOpenAIRequest(model, body, stream, credentials, opts = {}) {
  const result = {
    model: model,
    messages: [],
    stream: stream
  };

  // Max tokens — cap at the model's real output ceiling (opts.modelMaxOutput,
  // threaded from translateRequest), not the conservative 64000 default,
  // mirroring openai-to-claude. Otherwise a client cap like 128000 for a
  // 270000-output model is silently halved on this leg.
  if (body.max_tokens) {
    result.max_tokens = adjustMaxTokens(body, opts.modelMaxOutput || undefined);
  }

  // Temperature
  if (body.temperature !== undefined) {
    result.temperature = body.temperature;
  }

  // System message
  if (body.system) {
    let systemContent = Array.isArray(body.system)
      ? body.system.map(s => stripAnthropicBillingHeader(s.text || "")).filter(Boolean).join("\n")
      : stripAnthropicBillingHeader(body.system);

    if (opts.preserveCacheControl && Array.isArray(body.system) && body.system.some(s => s.cache_control)) {
      const systemParts = [];
      for (const block of body.system) {
        const text = stripAnthropicBillingHeader(block.text || "");
        if (text) {
          systemParts.push({ type: OPENAI_BLOCK.TEXT, text,
            ...(block.cache_control ? { cache_control: block.cache_control } : {}),
          });
        } else if (block.cache_control && systemParts.length) {
          // Removing a billing-only block must not remove its prefix cache boundary.
          systemParts[systemParts.length - 1].cache_control = block.cache_control;
        }
      }
      systemContent = systemParts.some(s => s.cache_control)
        ? systemParts : systemParts.map(s => s.text).join("\n");
    }
    
    if (Array.isArray(systemContent) ? systemContent.length > 0 : systemContent) {
      result.messages.push({
        role: ROLE.SYSTEM,
        content: systemContent
      });
    }
  }

  // Convert messages
  if (body.messages && Array.isArray(body.messages)) {
    for (let i = 0; i < body.messages.length; i++) {
      const msg = body.messages[i];
      const converted = convertClaudeMessage(msg, opts);
      if (converted) {
        // Handle array of messages (multiple tool results)
        if (Array.isArray(converted)) {
          result.messages.push(...converted);
        } else {
          result.messages.push(converted);
        }
      }
    }
  }

  // Fix missing tool responses - OpenAI requires every tool_call to have a response.
  // Local variant: scans contiguous tool replies + inserts "[No response received]"
  // (distinct from the global immediate-next check in concerns/toolCall, runs on the openai leg).
  fixMissingToolResponsesOpenAI(result.messages);
  result.messages = moveAssistantImagesToUserTurns(result.messages, opts);

  // Tools
  if (body.tools && Array.isArray(body.tools)) {
    result.tools = body.tools.map(tool => ({
      type: OPENAI_BLOCK.FUNCTION,
      function: {
        name: tool.name,
        description: String(tool.description || ""),
        parameters: tool.input_schema || { type: "object", properties: {} }
      }
    }));
  }

  // Tool choice
  if (body.tool_choice) {
    result.tool_choice = convertToolChoice(body.tool_choice);
  }

  if (body.reasoning_effort !== undefined) {
    result.reasoning_effort = body.reasoning_effort;
  } else if (body.output_config?.effort !== undefined) {
    result.reasoning_effort = body.output_config.effort;
  } else if (body.reasoning?.effort !== undefined) {
    result.reasoning_effort = body.reasoning.effort;
  }

  if (body.reasoning !== undefined) {
    result.reasoning = body.reasoning;
  }

  return result;
}

// Fix missing tool responses - add empty responses for tool_calls without responses
function fixMissingToolResponsesOpenAI(messages) {
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (msg.role === ROLE.ASSISTANT && msg.tool_calls && msg.tool_calls.length > 0) {
      const toolCallIds = msg.tool_calls.map(tc => tc.id);
      
      // Collect all tool response IDs that IMMEDIATELY follow this assistant message
      const respondedIds = new Set();
      let insertPosition = i + 1;
      for (let j = i + 1; j < messages.length; j++) {
        const nextMsg = messages[j];
        if (nextMsg.role === ROLE.TOOL && nextMsg.tool_call_id) {
          respondedIds.add(nextMsg.tool_call_id);
          insertPosition = j + 1;
        } else {
          break;
        }
      }
      
      // Find missing responses and insert them
      const missingIds = toolCallIds.filter(id => !respondedIds.has(id));
      
      if (missingIds.length > 0) {
        const missingResponses = missingIds.map(id => ({
          role: ROLE.TOOL,
          tool_call_id: id,
          content: "[No response received]"
        }));
        messages.splice(insertPosition, 0, ...missingResponses);
        i = insertPosition + missingResponses.length - 1;
      }
    }
  }
}

// Only user messages accept images on the Chat/Responses bridge. Keep the
// image and its provenance in a user turn after any pending tool replies.
function moveAssistantImagesToUserTurns(messages, opts) {
  const output = [];
  let pendingImages;
  for (const msg of messages) {
    if (pendingImages && msg.role !== ROLE.TOOL) {
      output.push({ role: ROLE.USER, content: pendingImages });
      pendingImages = undefined;
    }
    if (msg.role !== ROLE.ASSISTANT || !Array.isArray(msg.content)
        || !msg.content.some(part => part.type === OPENAI_BLOCK.IMAGE_URL)) {
      output.push(msg);
      continue;
    }
    const text = msg.content.filter(part => part.type !== OPENAI_BLOCK.IMAGE_URL);
    if (text.length || msg.tool_calls?.length) {
      output.push({ ...msg, content: text.length ? collapseTextParts(text, opts) : null });
    }
    pendingImages = [
      { type: OPENAI_BLOCK.TEXT, text: "[Image from previous assistant turn]" },
      ...msg.content.filter(part => part.type === OPENAI_BLOCK.IMAGE_URL),
    ];
  }
  if (pendingImages) output.push({ role: ROLE.USER, content: pendingImages });
  return output;
}

// Wrap mid-conversation system text so it ends as a user turn (avoids Anthropic prefill 400).
// Uses <instructions> tags that Claude models treat as authoritative directives.
function systemReminderText(content) {
  const parts = Array.isArray(content)
    ? content.filter(c => c?.type === CLAUDE_BLOCK.TEXT).map(c => c.text || "")
    : [typeof content === "string" ? content : ""];
  const text = parts.filter(Boolean).join("\n");
  if (!text.trim()) return "";
  return `<instructions>\n${text}\n</instructions>`;
}

// Shared by user images and screenshots hoisted out of tool replies.
function imagePart(source) {
  let url;
  if (source?.type === "base64" && typeof source.data === "string" && source.data
      && typeof source.media_type === "string" && source.media_type.startsWith("image/")) {
    url = encodeDataUri(source.media_type, source.data);
  } else if (source?.type === "url" && typeof source.url === "string"
      && /^https?:\/\//i.test(source.url) && URL.canParse(source.url)) {
    url = source.url;
  } else {
    return null;
  }
  return { type: OPENAI_BLOCK.IMAGE_URL, image_url: { url } };
}

// Never stringify a reasoning block as fallback tool output.
function isReasoningBlock(block) {
  return block?.type === CLAUDE_BLOCK.THINKING || block?.type === CLAUDE_BLOCK.REDACTED_THINKING
    || block?.type === RESPONSES_ITEM.REASONING;
}

// Convert single Claude message - returns single message or array of messages
function convertClaudeMessage(msg, opts = {}) {
  // Some clients send content as a single block object; normalize to the
  // one-element array every branch below (the system-reminder fold included)
  // expects. Must run BEFORE the role branch: systemReminderText only reads
  // arrays and strings, so a bare-object system turn was dropped outright.
  if (msg.content && typeof msg.content === "object" && !Array.isArray(msg.content)) {
    msg = { ...msg, content: [msg.content] };
  }
  // Mid-conversation system message -> user (per Anthropic placement rules)
  if (msg.role === ROLE.SYSTEM) {
    const text = systemReminderText(msg.content);
    return text ? { role: ROLE.USER, content: text } : null;
  }

  const role = msg.role === ROLE.USER || msg.role === ROLE.TOOL ? ROLE.USER : ROLE.ASSISTANT;
  
  // Simple string content
  if (typeof msg.content === "string") {
    return { role, content: msg.content };
  }

  // Array content
  if (Array.isArray(msg.content)) {
    const parts = [];
    const toolCalls = [];
    const toolResults = [];

    for (const block of msg.content) {
      switch (block.type) {
        case CLAUDE_BLOCK.TEXT:
          parts.push({ type: OPENAI_BLOCK.TEXT, text: block.text,
            ...(opts.preserveCacheControl && block.cache_control ? { cache_control: block.cache_control } : {}),
          });
          break;

        case CLAUDE_BLOCK.IMAGE: {
          const image = imagePart(block.source);
          if (image) parts.push(image);
          break;
        }

        case CLAUDE_BLOCK.TOOL_USE:
          toolCalls.push({
            id: block.id,
            type: OPENAI_BLOCK.FUNCTION,
            function: {
              name: block.name,
              arguments: JSON.stringify(block.input || {})
            }
          });
          break;

        case CLAUDE_BLOCK.TOOL_RESULT: {
          let resultContent = "";
          const resultImages = [];
          if (typeof block.content === "string") {
            resultContent = block.content;
          } else if (Array.isArray(block.content)) {
            const text = [];
            const other = [];
            for (const c of block.content) {
              if (c?.type === CLAUDE_BLOCK.IMAGE) {
                const image = imagePart(c.source);
                if (image) resultImages.push(image);
              } else if (c?.type === CLAUDE_BLOCK.TEXT) {
                text.push(c.text);
              } else if (c && !isReasoningBlock(c)) {
                other.push(c);
              }
            }
            resultContent = text.join("\n");
            if (!resultContent && !resultImages.length && other.length) resultContent = JSON.stringify(other);
          } else if (block.content && !isReasoningBlock(block.content)) {
            resultContent = JSON.stringify(block.content);
          }

          // Chat Completions has no tool error field. Encode failures in text
          // unless the next translator consumes the flag natively.
          const toolResult = { role: ROLE.TOOL, tool_call_id: block.tool_use_id, content: resultContent };
          if (block.is_error === true) {
            if (opts.targetFormat === FORMATS.COMMANDCODE) toolResult.is_error = true;
            else toolResult.content = JSON.stringify({ is_error: true, content: resultContent });
          }
          toolResults.push(toolResult);
          // The OpenAI tool role is text-only, so a screenshot or any other image a
          // tool returned would otherwise vanish. Hand it to the model in the user
          // turn that follows the tool messages, tagged with the call it came from.
          if (resultImages.length) {
            parts.push({ type: OPENAI_BLOCK.TEXT, text: `[Image from tool result ${block.tool_use_id}]` });
            parts.push(...resultImages);
          }
          break;
        }
      }
    }

    // Some Chat endpoints require plain text as a string. Preserve distinct
    // parts for multimodal turns, cache boundaries and downstream translators.
    const chatTarget = !opts.targetFormat || opts.targetFormat === FORMATS.OPENAI;
    const content = chatTarget && parts.length > 1 && parts.every(p => p.type === OPENAI_BLOCK.TEXT && !p.cache_control)
      ? parts.map(p => p.text).join("\n") : collapseTextParts(parts, opts);

    if (toolResults.length > 0) {
      if (parts.length > 0) toolResults.push({ role: ROLE.USER, content });
      return toolResults;
    }

    if (toolCalls.length > 0) {
      const result = { role: ROLE.ASSISTANT };
      if (parts.length > 0) result.content = content;
      result.tool_calls = toolCalls;
      return result;
    }

    if (parts.length > 0) return { role, content };

    // Empty content array
    if (msg.content.length === 0) {
      return { role, content: "" };
    }
  }

  return null;
}

// Convert tool choice
function convertToolChoice(choice) {
  if (!choice) return "auto";
  if (typeof choice === "string") return choice;
  
  switch (choice.type) {
    case "none": return "none";
    case "auto": return "auto";
    case "any": return "required";
    case "tool": return { type: OPENAI_BLOCK.FUNCTION, function: { name: choice.name } };
    default: return "auto";
  }
}

// Register
register(FORMATS.CLAUDE, FORMATS.OPENAI, claudeToOpenAIRequest, null);
