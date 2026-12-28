import { getProviderCustomModelRows } from "@/shared/utils/providerCustomModels";
import REGISTRY from "open-sse/providers/registry/index.js";

// Like getModelInfo, match built-in IDs and aliases case-insensitively before
// considering a dashboard node prefix. A slash would split the prefix early.
const reservedPrefixes = new Set(REGISTRY.flatMap(({ id, alias, aliases = [] }) =>
  [id, alias, ...aliases].filter(Boolean).map(value => value.toLowerCase())
));

export function getCompatibleModelList({ providerStorageAlias, providerDisplayAlias, customModels, modelAliases, connections }) {
  const configuredPrefix = providerDisplayAlias?.trim() || providerStorageAlias;
  const prefixConflict = reservedPrefixes.has(configuredPrefix.toLowerCase()) || /[/\p{Cc}]/u.test(configuredPrefix);
  const prefix = prefixConflict ? providerStorageAlias : configuredPrefix;

  // Resolve saved targets for this view only. The original node ID and alias keys
  // still identify which record to delete, even when the public prefix changes.
  const targets = [];
  for (const [alias, target] of Object.entries(modelAliases || {})) {
    const slash = typeof target === "string" ? target.indexOf("/") : -1;
    const provider = slash > 0 ? target.slice(0, slash) : target?.provider;
    const id = slash > 0 ? target.slice(slash + 1) : target?.model;
    if (provider !== providerStorageAlias && provider !== prefix) continue;
    if (typeof id !== "string" || !id.trim()) continue;
    targets.push([alias, `${providerStorageAlias}/${id}`]);
  }

  const rows = getProviderCustomModelRows({
    providerAlias: providerStorageAlias,
    customModels,
    modelAliases: Object.fromEntries(targets),
    type: "llm",
  });
  return {
    prefixConflict,
    activeConnection: connections.find((conn) => conn.isActive !== false),
    models: rows.map((row) => ({ ...row, publicModel: `${prefix}/${row.id}` })),
  };
}

export async function testCompatibleModel(publicModel, send = fetch) {
  try {
    const response = await send("/api/models/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: publicModel }),
    });
    const data = await response.json().catch(() => null);
    // The dashboard route can return HTTP 200 with an upstream failure in the body.
    const status = response.ok ? data?.status : response.status;
    if (Number.isInteger(status) && status >= 400 && status < 600) {
      const reason = {
        401: "Xác thực thất bại",
        403: "Không có quyền sử dụng mô hình",
        404: "Không tìm thấy mô hình hoặc đường dẫn API",
        408: "Đã hết thời gian chờ phản hồi",
        429: "Đã chạm hạn mức, hãy thử lại sau",
        504: "Đã hết thời gian chờ phản hồi",
      }[status] || (status >= 500 ? "Dịch vụ đang gặp lỗi" : "Không thể kiểm tra mô hình");
      return { ok: false, error: `${reason} (HTTP ${status}).` };
    }
    const validStatus = status === undefined || (Number.isInteger(status) && status >= 200 && status < 300);
    if (response.ok && validStatus && data?.ok === true && !data.error) return { ok: true };
    if (data?.error === "Provider returned no completion choices for this model") {
      return { ok: false, error: "Mô hình không trả về câu trả lời." };
    }
    // Don't render arbitrary provider messages: they may include request details.
    const error = data?.ok === false || data?.error
      ? "Kiểm tra mô hình thất bại."
      : "Phản hồi kiểm tra mô hình không hợp lệ.";
    return { ok: false, error };
  } catch {
    return { ok: false, error: "Không thể kết nối với Vela để kiểm tra mô hình." };
  }
}
