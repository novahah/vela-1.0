import { compatibleEndpoint } from "open-sse/utils/compatibleEndpoint.js";
import { FILTERS } from "@/app/api/providers/suggested-models/filters.js";
import { velaCatalogModels } from "@/shared/constants/velaCatalog.js";

const TIMEOUT = "Dịch vụ phản hồi quá chậm";
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const hasText = value => typeof value === "string" && value.trim().length > 0;

function hasError(data) {
  if (!isRecord(data)) return false;
  const errors = Array.isArray(data.errors) ? data.errors.length : data.errors;
  return Boolean(data.error || errors || data.success === false || data.ok === false ||
    data.type === "error" || data.object === "error" || data.status >= 400 || data.statusCode >= 400 ||
    ["error", "failed", "cancelled", "canceled"].includes(data.status));
}

function isTimeout(err) {
  return [err, err?.cause].some(e => ["TimeoutError", "AbortError"].includes(e?.name) ||
    ["ETIMEDOUT", "ABORT_ERR", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"].includes(e?.code));
}

async function readJson(response) {
  try {
    return await response.json();
  } catch (err) {
    // An abort during the body read is a transport failure, not malformed JSON.
    if (err?.name === "SyntaxError") return null;
    throw err;
  }
}

function failure(statusCode) {
  const message = {
    408: TIMEOUT, 504: TIMEOUT,
    401: "Không xác thực được khóa API", 403: "Tài khoản không có quyền truy cập dịch vụ này",
    402: "Cần kiểm tra thanh toán", 404: "Không tìm thấy đường dẫn API hoặc mô hình",
    405: "Dịch vụ không hỗ trợ thao tác này", 429: "Đã chạm hạn mức, hãy thử lại sau",
  }[statusCode] || (statusCode >= 500 ? "Dịch vụ tạm thời không khả dụng" : "Phản hồi API không hợp lệ");
  return { valid: false, error: `${message} (HTTP ${statusCode})`, statusCode };
}

export function catalogRows(data) {
  const rows = Array.isArray(data) ? data : data?.data ?? data?.models ?? data?.results;
  if (hasError(data) || !Array.isArray(rows)) return null;
  const seen = new Set();
  const models = [];
  for (const row of rows) {
    const id = typeof row === "string" ? row : row?.id || row?.model || row?.name;
    if (hasError(row) || !hasText(id) || seen.has(id.trim())) continue;
    seen.add(id.trim());
    models.push({ ...(typeof row === "object" ? row : {}), id: id.trim() });
  }
  return models.length ? models : null;
}

function validMessage(message, textType, truncated) {
  if (!isRecord(message) || hasError(message)) return false;
  const { role, content } = message;
  if (role !== undefined && role !== "assistant") return false;
  // Minimal providers omit content entirely; only explicit truncation permits empty text parts.
  if (content === undefined) return true;
  if (textType === "text" && (content === null || typeof content === "string")) return true;
  return Array.isArray(content) && (truncated || content.length > 0) && content.every(part =>
    isRecord(part) && !hasError(part) && (
      (part.type === textType && (truncated ? typeof part.text === "string" : hasText(part.text))) ||
      (part.type === "refusal" && hasText(part.refusal))
    ));
}

function validFunction(call) {
  return hasText(call?.name) && typeof call.arguments === "string" && !hasError(call);
}

function validChatChoice(item) {
  const { message, finish_reason: reason } = item;
  if (reason === "error" || !validMessage(message, "text", reason === "length")) return false;
  const calls = message.tool_calls ?? [];
  if (!Array.isArray(calls) || !calls.every(call => call?.type === "function" && !hasError(call) && validFunction(call.function))) return false;
  if (reason === "tool_calls") return calls.length > 0;
  if (message.function_call != null && !validFunction(message.function_call)) return false;
  if (reason === "function_call") return message.function_call != null;
  return message.content === undefined || Array.isArray(message.content) || hasText(message.content) || reason === "length" ||
    calls.length > 0 || message.function_call != null || hasText(message.refusal) ||
    hasText(message.reasoning_content) || hasText(message.reasoning);
}

function validResponseItem(item, status) {
  if (["queued", "in_progress"].includes(item.status)) return false;
  const truncated = status === "incomplete" || item.status === "incomplete";
  if (item.type === "reasoning") {
    if (item.summary === undefined) return hasText(item.encrypted_content);
    return Array.isArray(item.summary) && item.summary.every(part =>
      part?.type === "summary_text" && !hasError(part) && (truncated ? typeof part.text === "string" : hasText(part.text)));
  }
  if (item.type === "function_call") return validFunction(item);
  return item.type === "message" && validMessage(item, "output_text", truncated);
}

function validModelOutput(data, operation) {
  if (!isRecord(data) || hasError(data)) return false;
  if (operation === "messages" && (data.stop_reason === "error" || (data.role !== undefined && data.role !== "assistant"))) return false;
  if (operation === "responses" && ["queued", "in_progress"].includes(data.status)) return false;
  const output = operation === "messages" ? data.content : operation === "responses" ? data.output : data.choices;
  if (!Array.isArray(output) || !output.length) return false;
  return output.every(item => {
    if (!isRecord(item) || hasError(item)) return false;
    if (operation === "responses") return validResponseItem(item, data.status);
    if (operation === "chat/completions") return validChatChoice(item);
    return (item.type === "text" && hasText(item.text)) || (item.type === "thinking" && hasText(item.thinking)) ||
      (item.type === "redacted_thinking" && hasText(item.data)) ||
      (item.type === "tool_use" && hasText(item.name) && isRecord(item.input));
  });
}

export async function probeProvider({ provider, baseUrl, type, apiType, apiKey, modelId }, send = fetch) {
  const free = provider === "opencode";
  const anthropic = !free && type === "anthropic-compatible";
  if (!free && !hasText(apiKey)) return { valid: false, error: "Thiếu khóa API" };
  if (!free && !hasText(baseUrl)) return { valid: false, error: "Thiếu địa chỉ API" };
  const headers = { Accept: "application/json" };
  if (anthropic) Object.assign(headers, { "x-api-key": apiKey, "anthropic-version": "2023-06-01" });
  else if (!free) headers.Authorization = `Bearer ${apiKey.trim()}`;
  const request = (url, options) => send(url, { ...options, redirect: "error", signal: AbortSignal.timeout(15000), cache: "no-store" });
  try {
    const url = free ? "https://opencode.ai/zen/v1/models" : compatibleEndpoint(baseUrl, "models");
    const res = await request(url, { method: "GET", headers });
    if (res.ok) {
      const rows = catalogRows(await readJson(res));
      // The suggestion filter drops tier metadata, so check paid flags first.
      const ok = rows && (!free || FILTERS["opencode-free"](velaCatalogModels(provider, rows)).length > 0);
      return ok ? { valid: true, error: null, method: "models", statusCode: res.status } : failure(res.status);
    }
    // Only try inference on an explicitly supplied model when listing isn't supported.
    if (free || ![404, 405].includes(res.status) || !hasText(modelId)) return failure(res.status);
    const operation = anthropic ? "messages" : apiType === "responses" ? "responses" : "chat/completions";
    const model = modelId.trim();
    const body = operation === "responses" ? { model, input: "ping", max_output_tokens: 16, stream: false }
      : { model, messages: [{ role: "user", content: "ping" }], max_tokens: 1, stream: false };
    const answer = await request(compatibleEndpoint(baseUrl, operation), {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!answer.ok) return failure(answer.status);
    return validModelOutput(await readJson(answer), operation)
      ? { valid: true, method: operation, statusCode: answer.status, error: null } : failure(answer.status);
  } catch (err) {
    return { valid: false, error: isTimeout(err) ? TIMEOUT : "Không kết nối được với API. Kiểm tra địa chỉ và dịch vụ." };
  }
}
