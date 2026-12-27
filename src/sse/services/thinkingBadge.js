import { randomUUID } from "node:crypto";
import { canonicalizeUsage, estimateInputTokens, estimateOutputTokens } from "open-sse/utils/usageTracking.js";

// Observe the final client format, never the provider's signed/replayed history.
// Role, usage, pings and empty placeholders are not the start of an answer.
export function badgePhase(event) {
  const choice = event?.choices?.[0];
  const delta = choice?.delta ?? event?.delta;
  const block = event?.content_block ?? event?.item;
  const parts = (event?.response ?? event)?.candidates?.[0]?.content?.parts;
  const type = event?.type || "";
  if (event?.done || event?.error || choice?.finish_reason ||
      /^(message_stop|response\.(completed|done|failed|incomplete))$/.test(type)) return "end";
  if (event?.message?.content?.length ||
      delta?.content || delta?.tool_calls?.length || delta?.function_call || delta?.text ||
      delta?.type === "input_json_delta" || block?.type === "tool_use" || block?.type === "text" ||
      block?.type === "function_call" || block?.type === "message" ||
      /^response\.(output_text|function_call_arguments)\.delta$/.test(type) ||
      (Array.isArray(parts) && parts.some(p => p?.functionCall || (p?.text && !p.thought)))) return "answering";
  if (delta?.reasoning_content || delta?.reasoning || delta?.reasoning_details?.length ||
      delta?.thinking || event?.message?.thinking || block?.type === "thinking" ||
      block?.type === "redacted_thinking" || block?.type === "reasoning" ||
      /^response\.reasoning.*\.delta$/.test(type) ||
      (Array.isArray(parts) && parts.some(p => p?.thought))) return "thinking";
}

function sendBadge(message) {
  if (process.env.VELA_BADGE_IPC !== "1" || !process.connected || !process.send) return;
  try { process.send({ velaBadge: message }, () => {}); } catch { /* Launcher disconnected. */ }
}

function outputLength(event) {
  const delta = event?.choices?.[0]?.delta ?? event?.delta;
  if (typeof delta === "string") return delta.length;
  const parts = (event?.response ?? event)?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) return parts.reduce((n, part) => n + (typeof part?.text === "string" ? part.text.length : 0), 0);
  const values = [delta?.text, delta?.thinking, delta?.partial_json, delta?.content,
    delta?.reasoning_content ?? delta?.reasoning, event?.message?.thinking, event?.message?.content];
  if (Array.isArray(delta?.tool_calls)) for (const call of delta.tool_calls) values.push(call?.function?.arguments);
  return values.reduce((n, value) => n + (typeof value === "string" ? value.length : 0), 0);
}

export async function withThinkingBadge(signal, dispatch, notify = sendBadge, body) {
  if (signal?.aborted || (notify === sendBadge && process.env.VELA_BADGE_IPC !== "1")) return dispatch();
  const id = randomUUID();
  const input = estimateInputTokens(body);
  let output = 0;
  let reported = 0;
  let phase;
  let lastUpdate = 0;
  // Use gateway accounting, not the padded usage sent to clients. Multiple
  // successful calls (e.g. a fusion panel and its judge) each report once.
  function onUsage(usage, providerTotal) {
    if (!usage || usage.estimated || phase === "end") return;
    const total = providerTotal ?? usage.total_tokens ?? canonicalizeUsage(usage)?.total_tokens;
    if (Number.isSafeInteger(total) && total > 0) reported += total;
  }
  function update(next, failed = false) {
    if (phase === "end") return;
    const now = Date.now();
    if (next === phase && now - lastUpdate < 150) return;
    phase = next;
    lastUpdate = now;
    const final = phase === "end";
    const measured = final && reported > 0;
    const estimate = input + estimateOutputTokens(output);
    const tokens = measured ? reported : failed || !estimate ? null : estimate;
    notify({ id, phase, tokens, estimated: tokens !== null && !measured });
    if (final) signal?.removeEventListener("abort", abort);
  }
  const abort = () => update("end", true);
  signal?.addEventListener("abort", abort, { once: true });
  update("waiting");
  try {
    const onPhase = (next) => { if (next === "thinking" || next === "answering") update(next); };
  const response = await dispatch(onUsage, onPhase);
    if (!response?.ok || !response.body || phase === "end" ||
        !response.headers.get("content-type")?.includes("text/event-stream")) {
      update("end", !response?.ok || !reported);
      return response;
    }
    const decoder = new TextDecoder();
    let pending = "";
    let skipLine = false;
    let failed = false;
    const observer = new TransformStream({
      transform(bytes, controller) {
        controller.enqueue(bytes);
        if (phase === "end") return;
        const lines = (pending + decoder.decode(bytes, { stream: true })).split("\n");
        pending = lines.pop();
        for (const line of lines) {
          if (skipLine) { skipLine = false; continue; }
          if (!line.startsWith("data:") || line.length > 65536) continue;
          const data = line.slice(5).trim();
          if (data === "[DONE]") continue;
          let event;
          try { event = JSON.parse(data); } catch { continue; }
          if (event?.error || event?.type === "response.failed") failed = true;
          const next = badgePhase(event);
          // Usage may arrive AFTER finish_reason. Keep observing to EOF.
          if (next === "end") continue;
          const length = outputLength(event);
          output += length;
          if (length || next) update(next ?? phase);
        }
        if (pending.length > 65536) { pending = ""; skipLine = true; }
      },
    });
    response.body.pipeTo(observer.writable).then(() => update("end", failed), abort);
    return new Response(observer.readable, response);
  } catch (error) {
    abort();
    throw error;
  }
}
