import { compatibleEndpoint } from "open-sse/utils/compatibleEndpoint.js";

function failure(statusCode) {
  const message = {
    401: "Không xác thực được khóa API", 403: "Tài khoản không có quyền truy cập dịch vụ này",
    402: "Cần kiểm tra thanh toán", 404: "Không tìm thấy đường dẫn API hoặc mô hình",
    405: "Dịch vụ không hỗ trợ thao tác này", 429: "Đã chạm hạn mức, hãy thử lại sau",
  }[statusCode] || (statusCode >= 500 ? "Dịch vụ tạm thời không khả dụng" : "Phản hồi API không hợp lệ");
  return { valid: false, error: `${message} (HTTP ${statusCode})`, statusCode };
}

export function catalogRows(data) {
  const rows = Array.isArray(data) ? data : data?.data ?? data?.models ?? data?.results;
  if (data?.error || !Array.isArray(rows)) return null;
  const seen = new Set();
  const models = [];
  for (const row of rows) {
    const id = typeof row === "string" ? row : row?.id || row?.model || row?.name;
    if (typeof id !== "string" || !id.trim() || seen.has(id.trim())) continue;
    seen.add(id.trim());
    models.push({ ...(typeof row === "object" ? row : {}), id: id.trim() });
  }
  return rows.length && !models.length ? null : models;
}

export async function probeProvider({ provider, baseUrl, type, apiType, apiKey, modelId }, send = fetch) {
  const free = provider === "opencode";
  const anthropic = type === "anthropic-compatible";
  if (!free && !apiKey?.trim()) return { valid: false, error: "Thiếu khóa API" };
  if (!free && !baseUrl) return { valid: false, error: "Thiếu địa chỉ API" };
  const headers = { Accept: "application/json" };
  if (anthropic) Object.assign(headers, { "x-api-key": apiKey, "anthropic-version": "2023-06-01" });
  else if (!free) headers.Authorization = `Bearer ${apiKey.trim()}`;
  const request = (url, options) => send(url, { ...options, redirect: "error", signal: AbortSignal.timeout(15000), cache: "no-store" });
  try {
    const url = free ? "https://opencode.ai/zen/v1/models" : compatibleEndpoint(baseUrl, "models");
    const res = await request(url, { method: "GET", headers });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      const ok = catalogRows(data);
      return ok ? { valid: true, error: null, method: "models", statusCode: res.status } : failure(res.status);
    }
    // Only try inference on an explicitly supplied model when listing isn't supported.
    if (free || ![404, 405].includes(res.status) || !modelId?.trim()) return failure(res.status);
    const operation = anthropic ? "messages" : apiType === "responses" ? "responses" : "chat/completions";
    const model = modelId.trim();
    const body = operation === "responses" ? { model, input: "ping", max_output_tokens: 16, stream: false }
      : { model, messages: [{ role: "user", content: "ping" }], max_tokens: 1, stream: false };
    const answer = await request(compatibleEndpoint(baseUrl, operation), {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!answer.ok) return failure(answer.status);
    const data = await answer.json().catch(() => null);
    const output = anthropic ? data?.content : operation === "responses" ? data?.output : data?.choices;
    return !data?.error && Array.isArray(output) && output.length > 0
      ? { valid: true, method: operation, statusCode: answer.status, error: null } : failure(answer.status);
  } catch (err) {
    return { valid: false, error: err?.name === "TimeoutError" ? "Dịch vụ phản hồi quá chậm" : "Không kết nối được với API. Kiểm tra địa chỉ và dịch vụ." };
  }
}
