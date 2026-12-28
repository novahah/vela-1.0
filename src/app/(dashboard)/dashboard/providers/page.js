"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button, CardSkeleton, Modal, Toggle } from "@/shared/components";
import ProviderIcon from "@/shared/components/ProviderIcon";
import { AI_PROVIDERS, FREE_PROVIDERS, OAUTH_PROVIDERS } from "@/shared/constants/providers";
import { useNotificationStore } from "@/store/notificationStore";
import AddCompatibleModal from "./components/AddCompatibleModal";
import { buildCards, webApps, normalizeSearch, splitCards } from "./catalogView";

const accountProviders = { ...OAUTH_PROVIDERS, ...FREE_PROVIDERS };
const groups = [
  ["all", "Tất cả", () => true],
  ["saved", "Đã cấu hình", c => c.stats.total > 0],
  ["active", "Đang bật", c => !c.stats.allDisabled && (c.stats.total || c.info.noAuth)],
  ["off", "Đã tắt", c => c.stats.allDisabled],
  ["new", "Chưa kết nối", c => c.state === "new"],
  ["free", "Có gói miễn phí", c => !c.info.custom && !c.info.savedOnly],
  ["custom", "Tự thêm", c => c.info.custom],
  ["errors", "Cần kiểm tra", c => c.state === "error"],
];

function Logo({ id, name }) {
  return <span className="v-logo" aria-hidden="true"><ProviderIcon providerId={id} alt="" size={28} fallbackText={name.slice(0, 2)} /></span>;
}

export default function ProvidersPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState("");
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [more, setMore] = useState("");
  const [modal, setModal] = useState("");
  const [report, setReport] = useState(null);
  const notify = useNotificationStore();
  const load = useCallback(signal => {
    return Promise.all(["providers", "provider-nodes"].map(async resource => {
      const res = await fetch(`/api/${resource}`, { cache: "no-store", signal });
      if (!res.ok) throw new Error();
      return res.json();
    })).then(([providers, nodes]) => {
      if (!Array.isArray(providers.connections) || !Array.isArray(nodes.nodes)) throw new Error();
      if (!signal?.aborted) { setData({ connections: providers.connections, nodes: nodes.nodes }); setError(false); }
    }).catch(() => { if (!signal?.aborted) setError(true); });
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);
  const cards = useMemo(() => data ? buildCards(AI_PROVIDERS, data.nodes, data.connections) : [], [data]);
  const selected = groups.find(([id]) => id === group);
  const search = normalizeSearch(query);
  const filtered = cards.filter(selected[2]).filter(c => c.search.includes(search));
  const sites = group === "all" ? webApps.filter(w => normalizeSearch(`${w.name} web ${w.name === "Claude" ? "Claude Code" : ""}`).includes(search)) : [];
  async function checkConnections(items) {
    if (busy) return;
    const targets = items.filter(c => c.stats.total && !c.stats.allDisabled);
    if (!targets.length) return;
    if (targets.length > 1 && !window.confirm(`Kiểm tra ${targets.length} dịch vụ đang bật? Yêu cầu có thể dùng hạn mức của bạn.`)) return;
    setBusy(targets.length === 1 ? targets[0].info.id : "batch");
    const rows = [];
    try {
      for (const { info } of targets) {
        try {
          const res = await fetch("/api/providers/test-batch", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode: "provider", providerId: info.id }) });
          const result = await res.json();
          if (!res.ok || !Array.isArray(result.results)) throw new Error();
          rows.push(...result.results.map(item => ({ ...item, name: info.name })));
        } catch { rows.push({ name: info.name, valid: false, unavailable: true }); }
      }
      setReport({ name: targets.length === 1 ? targets[0].info.name : "kết nối", items: rows });
    } finally { await load(); setBusy(""); }
  }
  async function update(card, active) {
    if (busy) return;
    setBusy(card.info.id);
    try {
        const results = await Promise.allSettled(card.accounts.map(c => fetch(`/api/providers/${encodeURIComponent(c.id)}`, {
          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: active }),
        })));
        if (results.some(r => r.status !== "fulfilled" || !r.value.ok)) throw new Error();
    } catch { notify.error("Không thực hiện được thao tác. Hãy kiểm tra lại kết nối."); }
    finally { await load(); setBusy(""); }
  }
  function created(node) {
    setData(prev => ({ ...prev, nodes: [...prev.nodes, node] }));
    setQuery(""); setGroup("custom"); setModal("");
  }
  if (error) return <div role="alert" className="v-empty">Không tải được kết nối. <Button onClick={() => load()}>Thử lại</Button></div>;
  if (!data) return <CardSkeleton />;
  return <div className="v-hub">
    <div className="v-toolbar v-catalog-tools">
      <label className="v-find"><span aria-hidden="true" className="material-symbols-outlined">search</span><input type="search" aria-label="Tìm dịch vụ" placeholder="Tìm tên hoặc tiền tố…" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <select aria-label="Lọc dịch vụ" value={group} onChange={e => setGroup(e.target.value)}>
        {groups.map(([id, label, match]) => <option key={id} value={id}>{label} ({cards.filter(match).length})</option>)}
      </select>
      <Button variant="ghost" icon="refresh" aria-label="Làm mới" title="Làm mới" className="px-3" onClick={() => load()} disabled={!!busy} />
      <Button icon="add" onClick={() => setModal("choose")}>Thêm API</Button>
    </div>
    <Modal isOpen={modal === "choose"} onClose={() => setModal("")} title="Thêm API tương thích">
      <div className="grid gap-3 sm:grid-cols-2">
        <Button variant="secondary" onClick={() => setModal("openai")}>API OpenAI</Button>
        <Button variant="secondary" onClick={() => setModal("anthropic")}>API Anthropic</Button>
      </div>
    </Modal>
    {splitCards(filtered, accountProviders).map(({id, name, items}) => <section key={id} className="v-catalog" aria-labelledby={`group-${id}`}>
      <div className="v-toolbar"><h2 id={`group-${id}`}>{name} <small>{items.length}</small></h2>
        {items.some(c => c.stats.total && !c.stats.allDisabled) && <Button size="sm" variant="secondary" icon="play_arrow" disabled={!!busy}
          onClick={() => checkConnections(items)}>{busy === "batch" ? "Đang kiểm tra…" : "Kiểm tra nhóm"}</Button>}
      </div>
      <div className="v-cards">{items.map(card => {
        const { info, stats, state, label } = card;
        const href = `/dashboard/providers/${encodeURIComponent(info.id)}`;
        return <article key={info.id} className="v-card lg-surface">
          <div className="v-head">
            <Link href={href} prefetch={false} aria-label={`Quản lý ${info.name}`}>
              <Logo id={info.iconId || info.id} name={info.name}/>
              <div><h3 data-i18n-skip="true">{info.name}</h3>
                <span className={`v-status ${state}`}>{stats.total ? `${stats.total} kết nối` : label}{state === "error" ? ` · ${label}` : ""}</span>
                {info.id === "opencode" && <small className="block mt-1">OpenCode Infinite · Trạng thái</small>}
              </div>
            </Link>
            {stats.total > 0 && <Toggle title={`Bật hoặc tắt ${info.name}`} size="sm" checked={!stats.allDisabled} disabled={!!busy} onChange={active => update(card, active)} />}
            <button type="button" className="v-more" aria-label={`Tùy chọn ${info.name}`} aria-expanded={more === info.id} onClick={() => setMore(more === info.id ? "" : info.id)}>•••</button>
          </div>
          {more === info.id && <footer>
            {info.alias && <code>{info.alias}</code>}
            <Link href={`${href}?panel=models`} prefetch={false}>Mô hình</Link>
            {stats.total > 0 && <button type="button" disabled={!!busy || stats.allDisabled} onClick={() => checkConnections([card])} aria-label={`Kiểm tra ${info.name}`}>{busy === info.id ? "Đang xử lý…" : "Kiểm tra"}</button>}
          </footer>}
        </article>;
      })}</div>
    </section>)}
    {sites.length > 0 && <section className="v-web" aria-labelledby="web-apps"><h2 id="web-apps">Trò chuyện trên web</h2>
      <p>Mở trang chính thức trong thẻ mới. Tài khoản web không cấp quyền API.</p>
      <div>{sites.map(w => {
        const linked = w.prefix && cards.find(c => c.info.custom && c.info.alias?.trim().toLowerCase() === w.prefix);
        return <article key={w.name}><a href={w.url} target="_blank" rel="noopener noreferrer"><Logo id={w.icon} name={w.name}/>{w.name}<span aria-hidden="true">↗</span></a>
          {linked && <Link href={`/dashboard/providers/${encodeURIComponent(linked.info.id)}?panel=models`}>Mô hình · {linked.label}</Link>}
          {w.name === "Claude" && <Link href="/dashboard/cli-tools">Cấu hình Claude Code</Link>}
          {!linked && ["ChatGPT", "Claude"].includes(w.name) && <button className="text-sm text-brand-600" type="button" onClick={() => setModal(w.name === "Claude" ? "anthropic" : "openai")}>Thêm API</button>}</article>;
      })}</div></section>}
    {!filtered.length && !sites.length && <div className="v-empty" role="status">Không có kết nối phù hợp. <button type="button" onClick={() => {setGroup("all");setQuery("");}}>Xem tất cả</button></div>}
    {["anthropic", "openai"].includes(modal) && <AddCompatibleModal key={modal} variant={modal} isOpen onClose={() => setModal("")} onCreated={created} />}
    <Modal isOpen={!!report} onClose={() => setReport(null)} title={`Kiểm tra ${report?.name || ""}`}>
      {!report?.items.length && <p>Không có kết nối đang bật.</p>}
      {report?.items.map((item, i) => <p key={item.connectionId || i} className="py-2">{i+1}. {item.name}: {item.unavailable ? "Không nhận được kết quả" : item.valid ? "Thành công" : "Không thành công"} {item.statusCode ? `(HTTP ${item.statusCode})` : ""}{item.latencyMs != null && ` · ${item.latencyMs} ms`}</p>)}
    </Modal>
  </div>;
}
