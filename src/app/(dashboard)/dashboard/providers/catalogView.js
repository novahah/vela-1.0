import { isVelaProvider } from "@/shared/constants/velaCatalog.js";
import { getStatusVariant } from "@/shared/utils/connectionStatus.js";
import { sortProviderCards } from "./utils";

export const webApps = [
  { name: "ChatGPT", icon: "openai", url: "https://chatgpt.com/", prefix: "cgw", alias: "Chat GPT" },
  { name: "Gemini", icon: "gemini", url: "https://gemini.google.com/app", prefix: "gw2a" },
  { name: "Claude", icon: "claude", url: "https://claude.ai/", prefix: "cw", alias: "Claude Code" },
  { name: "DeepSeek", icon: "deepseek", url: "https://chat.deepseek.com/" },
];

export function normalizeSearch(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("đ", "d").replace(/[\s_/-]+/g, " ").trim();
}

const groups = [
  ["all", "Tất cả", () => true],
  ["saved", "Đã cấu hình", c => c.stats.total > 0],
  ["active", "Đang bật", c => c.stats.enabled > 0],
  ["ok", "Hoạt động tốt", c => c.state === "ok"],
  ["pending", "Có kết nối chưa kiểm tra", c => c.stats.pending > 0],
  ["errors", "Có kết nối lỗi", c => c.stats.failed > 0],
  ["partial", "Kết quả hỗn hợp", c => c.state === "partial"],
  ["off", "Đã tắt", c => c.stats.allDisabled],
  ["new", "Chưa kết nối", c => c.state === "new"],
  ["direct", "Không cần khóa", c => c.info.noAuth],
  ["free", "Có gói miễn phí", c => !c.info.custom && !c.info.savedOnly],
  ["custom", "Tự thêm", c => c.info.custom],
];

function webSearch(site) {
  return site ? `${site.name} Web ${site.prefix || ""} ${site.alias || ""}` : "";
}

export function filterCatalog(cards, query, group) {
  const words = normalizeSearch(query).split(" ");
  const matches = text => words.every(word => text.includes(word));
  const found = cards.filter(c => matches(c.search));
  const filters = groups.map(([id, label, match]) => ({ id, label, count: found.filter(match).length }));
  const filtered = found.filter(groups.find(([id]) => id === group)[2]);
  const sites = group === "all" ? webApps.filter(w => matches(normalizeSearch(webSearch(w)))) : [];
  return { filters, filtered, sites };
}

function connectionHealth(accounts, noAuth) {
  const total = accounts.length;
  const enabled = accounts.filter(c => c.isActive !== false);
  const results = enabled.map(c => getStatusVariant(c.isActive, c.testStatus));
  const good = results.filter(status => status === "success").length;
  const failed = results.filter(status => status === "error").length;
  const pending = enabled.length - good - failed;
  const allDisabled = total > 0 && !enabled.length;
  const stats = { total, enabled: enabled.length, good, failed, pending, allDisabled, hasActiveConnection: good > 0 };
  if (!total) return noAuth
    ? { stats, state: "open", label: "Không cần khóa · Chưa kiểm tra" }
    : { stats, state: "new", label: "Chưa kết nối" };
  if (allDisabled) return { stats, state: "off", label: "Đã tắt" };

  const parts = [good && `${good} tốt`, failed && `${failed} lỗi`, pending && `${pending} chưa kiểm tra`].filter(Boolean);
  const state = parts.length > 1 ? "partial" : good ? "ok" : failed ? "error" : "pending";
  return { stats, state, label: parts.join(" · ") };
}

export function healthSummary(cards) {
  const counts = { total: 0, enabled: 0, good: 0, failed: 0, pending: 0 };
  for (const { stats } of cards) {
    for (const field of Object.keys(counts)) counts[field] += stats[field];
  }
  return counts;
}

// Keep only typed diagnostics; batch results can also contain account names and raw errors.
export function checkResult(name, item) {
  const { valid, statusCode, latencyMs } = item || {};
  return {
    name, valid: valid === true, unavailable: typeof valid !== "boolean",
    statusCode: Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599 ? statusCode : null,
    latencyMs: Number.isFinite(latencyMs) && latencyMs >= 0 ? latencyMs : null,
  };
}

export function buildCards(registry, nodes, connections) {
  const saved = new Set(connections.map(c => c.provider));
  const builtIns = Object.values(registry)
    .filter(p => !p.hidden && (p.serviceKinds ?? ["llm"]).includes("llm") && (isVelaProvider(p.id) || saved.has(p.id)))
    .map(p => ({ ...p, savedOnly: !isVelaProvider(p.id) }));
  const custom = nodes.filter(n => ["openai-compatible", "anthropic-compatible"].includes(n.type))
    .map(n => ({ id: n.id, name: n.name || n.prefix, alias: n.prefix, custom: true, protocol: n.type === "anthropic-compatible" ? "Messages" : n.apiType === "responses" ? "Responses" : "Chat",
      iconId: n.type === "anthropic-compatible" ? "anthropic" : "openai" }));
  const cards = [...builtIns, ...custom].map(info => {
    const accounts = connections.filter(c => c.provider === info.id);
    const { stats, state, label } = connectionHealth(accounts, info.noAuth);
    const prefix = info.custom && typeof info.alias === "string" && info.alias.trim().toLowerCase();
    const site = prefix && webApps.find(w => w.prefix === prefix);
    const infinite = info.id === "opencode";
    const separateService = infinite ? "OpenCode Infinite" : site ? `${site.name} Web` : null;
    const search = normalizeSearch([
      info.name, info.alias, info.id, info.protocol, label, webSearch(site),
      infinite && "OpenCode Infinite Open Code Inf oc inf",
      stats.total && "Đã cấu hình", stats.enabled && "Đang bật",
      state === "partial" && "Kết quả hỗn hợp", state === "ok" && "Hoạt động tốt",
    ].filter(Boolean).join(" "));
    return { info, stats, state, label, accounts, search, separateService, webPrefix: site?.prefix };
  });
  return sortProviderCards(cards).sort((a,b) => Number(b.stats.total > 0) - Number(a.stats.total > 0));
}

export function splitCards(cards, oauth) {
  const buckets = [
    { id: "saved", name: "Đã cấu hình", items: [] },
    { id: "custom", name: "API tự thêm", items: [] },
    { id: "direct", name: "Dùng trực tiếp", items: [] },
    { id: "oauth", name: "Đăng nhập tài khoản", items: [] },
    { id: "key", name: "Kết nối bằng khóa API", items: [] },
  ];
  for (const card of cards) {
    const { info, stats } = card;
    const key = stats.total ? "saved" : info.custom ? "custom" : info.noAuth ? "direct" :
      oauth[info.id] || info.authModes?.includes("oauth") ? "oauth" : "key";
    buckets.find(b => b.id === key).items.push(card);
  }
  return buckets.filter(b => b.items.length);
}
