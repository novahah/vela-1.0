import { isVelaProvider } from "@/shared/constants/velaCatalog.js";
import { sortProviderCards } from "./utils";

export const webApps = [
  { name: "ChatGPT", icon: "openai", url: "https://chatgpt.com/", prefix: "cgw" },
  { name: "Gemini", icon: "gemini", url: "https://gemini.google.com/app", prefix: "gw2a" },
  { name: "Claude", icon: "claude", url: "https://claude.ai/", prefix: "cw" },
  { name: "DeepSeek", icon: "deepseek", url: "https://chat.deepseek.com/" },
];

export function normalizeSearch(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("đ", "d").trim();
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
    const enabled = accounts.filter(c => c.isActive !== false);
    const failed = enabled.filter(c => ["error", "expired", "unavailable"].includes(c.testStatus));
    const good = enabled.filter(c => ["active", "success"].includes(c.testStatus));
    const allDisabled = accounts.length > 0 && !enabled.length;
    const state = allDisabled ? "off" : failed.length ? "error" : good.length ? "ok" : info.noAuth ? "open" : enabled.length ? "pending" : "new";
    const label = { off: "Đã tắt", error: `${failed.length} kết nối lỗi`, ok: `${good.length} kết nối tốt`, open: "Không cần khóa", pending: "Chưa kiểm tra", new: "Chưa kết nối" }[state];
    const stats = { total: accounts.length, allDisabled, hasActiveConnection: good.length > 0 };
    return { info, stats, state, label, accounts, search: normalizeSearch(`${info.name} ${info.alias || ""} ${info.id} ${info.id === "opencode" ? "OpenCode Infinite Open Code Inf oc inf" : ""} ${label}`) };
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
