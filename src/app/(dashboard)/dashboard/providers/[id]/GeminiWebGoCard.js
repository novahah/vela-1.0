// src/app/(dashboard)/dashboard/providers/[id]/GeminiWebGoCard.js — one-click Google login, auto model & AGY sync, and live quota.
"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, Badge, Button } from "@/shared/components";

function formatReset(value) {
  if (!value) return "";
  try {
    const dt = new Date(typeof value === "number" && value < 1e12 ? value * 1000 : value);
    if (Number.isNaN(dt.getTime())) return String(value);
    return dt.toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
  } catch {
    return String(value);
  }
}

export default function GeminiWebGoCard() {
  const [state, setState] = useState(null);
  const [quota, setQuota] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [cookieText, setCookieText] = useState("");
  const [cookieLabel, setCookieLabel] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/providers/gemini-web2api", { cache: "no-store" });
      const data = await res.json();
      setState(data);
      return data;
    } catch {
      setState({ healthy: false, error: "Không gọi được API Gemini Web (Go)" });
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Poll automatically until Google login finishes and cookie + models + AGY are synced.
  useEffect(() => {
    const status = state?.login?.status;
    if (status !== "pending" && status !== "waiting" && status !== "running" && status !== "opening") return;
    const timer = setInterval(async () => {
      const data = await load();
      if (data?.login?.synced) {
        const agyCount = data?.lastSync?.agy?.count;
        setNotice({
          ok: true,
          text: `Đăng nhập xong — đã tự import model và sync ${agyCount ?? "toàn bộ"} model sang AGY.`,
        });
      } else if (data?.login?.status === "error") {
        setNotice({ ok: false, text: data.login.error || "Đăng nhập thất bại" });
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [state?.login?.status, load]);

  const act = useCallback(async (action, extra = {}) => {
    setBusy(action);
    setNotice(null);
    try {
      const res = await fetch("/api/providers/gemini-web2api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await res.json();
      setState(data);
      const ok = res.ok && data.ok !== false;
      if (action === "browser-login" && ok) {
        const label = data?.profile ? ` (${data.profile})` : "";
        setNotice({ ok: true, text: `Đang mở Chromium${label} — chờ trang gemini.google.com tải xong rồi hệ thống tự lưu cookie (có OSID), import model và sync sang AGY.` });
      } else if (action === "delete-cookie" && ok) {
        setConfirmDeleteId(null);
        setQuota((prev) => (prev && Array.isArray(prev.accounts)
          ? { ...prev, accounts: prev.accounts.filter((a) => a.id !== extra.id) }
          : prev));
        setNotice({ ok: true, text: `Đã xóa tài khoản #${extra.id}.` });
      } else if (action === "paste-cookie" && ok) {
        setCookieText("");
        setCookieLabel("");
        setNotice({
          ok: true,
          text: `Đã lưu cookie, import ${(data.syncedModels || []).length} model và sync ${data?.agy?.count ?? 0} model sang AGY.`,
        });
      } else if (action === "sync-models" && ok) {
        setNotice({
          ok: true,
          text: `Đã import ${(data.syncedModels || []).length} model vào Vela & sync ${data?.agy?.count ?? 0} model sang AGY.`,
        });
      } else if (action === "quota" && ok) {
        setQuota(data.quota || null);
        const count = Array.isArray(data.quota?.accounts) ? data.quota.accounts.length : 0;
        setNotice({ ok: true, text: count > 0 ? `Đã tải quota live của ${count} tài khoản.` : "Chưa có tài khoản cookie để xem quota (đang chạy ẩn danh)." });
      } else if (action === "check-all" && ok) {
        setNotice({ ok: true, text: "Đã kiểm tra toàn bộ tài khoản." });
      } else if (!ok) {
        setNotice({ ok: false, text: data?.error || "Thao tác thất bại" });
      }
    } catch (e) {
      setNotice({ ok: false, text: e?.message || "Lỗi kết nối" });
    } finally {
      setBusy("");
    }
  }, []);

  const healthy = Boolean(state?.healthy);
  const cookies = state?.cookies || { total: 0, enabled: 0, healthy: 0, items: [] };
  const healthyCount = typeof cookies.healthy === "number"
    ? cookies.healthy
    : cookies.items.filter((a) => a.enabled && a.health !== "dead" && a.hasOsid !== false).length;
  const models = state?.models || [];
  const loginStatus = state?.login?.status || null;
  const loginActive = loginStatus === "pending" || loginStatus === "waiting" || loginStatus === "running" || loginStatus === "opening";
  const quotaAccounts = Array.isArray(quota?.accounts) ? quota.accounts : [];

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className={`inline-flex items-center justify-center w-10 h-10 rounded-full ${healthy ? "bg-blue-500/10 text-blue-500" : "bg-red-500/10 text-red-500"}`}>
            <span className="material-symbols-outlined text-[20px]">auto_awesome</span>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold">Tài khoản Google Gemini</p>
              {loading ? (
                <Badge variant="default" size="sm">Checking</Badge>
              ) : healthy ? (
                <Badge variant="success" size="sm">Running</Badge>
              ) : (
                <Badge variant="error" size="sm">Offline</Badge>
              )}
              <Badge variant={healthyCount > 0 ? (healthyCount < cookies.total ? "warning" : "primary") : (cookies.total > 0 ? "error" : "warning")} size="sm">
                {cookies.total > 0 ? `${healthyCount}/${cookies.total} hoạt động` : "Ẩn danh"}
              </Badge>
            </div>
            <p className="text-xs text-text-muted truncate">
              {healthy
                ? (cookies.enabled > 0
                    ? `${models.length} model đã nối Vela + AGY`
                    : "Bấm Login Google 1 lần để tự mở model mới & sync sang AGY")
                : (state?.error || "Service gemini-web2api chưa chạy")}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {loginActive ? (
            <Button size="sm" variant="secondary" icon="close" disabled={!!busy} onClick={() => act("cancel-login")}>
              Hủy
            </Button>
          ) : (
            <>
              <Button size="sm" variant="primary" icon="login" disabled={!healthy || !!busy} onClick={() => act("browser-login")}>
                {busy === "browser-login" ? "Đang mở..." : "Login Google"}
              </Button>
              {cookies.total > 0 && (
                <Button size="sm" variant="secondary" icon="add" disabled={!healthy || !!busy} onClick={() => act("browser-login", { newAccount: true })}>
                  Thêm TK
                </Button>
              )}
            </>
          )}
          <Button size="sm" variant="secondary" icon="data_usage" disabled={!healthy || !!busy} onClick={() => act("quota")}>
            {busy === "quota" ? "Đang tải..." : "Xem quota"}
          </Button>
          <Button size="sm" variant="secondary" icon="sync" disabled={!healthy || !!busy} onClick={() => act("sync-models")}>
            {busy === "sync-models" ? "Đang sync..." : "Sync + AGY"}
          </Button>
          <Button size="sm" variant="ghost" icon={showAdvanced ? "expand_less" : "expand_more"} onClick={() => setShowAdvanced((v) => !v)}>
            Nâng cao
          </Button>
        </div>
      </div>

      {cookies.items.length > 0 && (
        <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
          {cookies.items.map((acc) => {
            const missingOsid = acc.hasOsid === false || /OSID/i.test(acc.lastError || "");
            const isDead = acc.health === "dead" || missingOsid;
            const badgeVariant = !acc.enabled ? "warning" : (isDead ? "error" : (acc.health === "ok" ? "success" : "default"));
            const badgeText = !acc.enabled ? "Tắt" : (missingOsid ? "Thiếu OSID" : (isDead ? "Lỗi" : (acc.health === "ok" ? "OK" : "Chưa kiểm")));
            const confirming = confirmDeleteId === acc.id;
            return (
              <div key={acc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-sidebar/40 px-3 py-2 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-text-main">{acc.label}</span>
                    <span className="text-text-muted">#{acc.id}</span>
                    <Badge variant={badgeVariant} size="sm">{badgeText}</Badge>
                  </div>
                  {acc.lastError && (
                    <p className="mt-0.5 break-words text-red-500">
                      {missingOsid ? "Thiếu cookie OSID — bấm Xóa rồi dùng \"Thêm TK\" (chờ trang Gemini tải xong). " : ""}
                      {acc.lastError}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {confirming ? (
                    <>
                      <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => setConfirmDeleteId(null)}>
                        Hủy
                      </Button>
                      <Button size="sm" variant="primary" icon="delete" disabled={!!busy} onClick={() => act("delete-cookie", { id: acc.id })}>
                        {busy === "delete-cookie" ? "Đang xóa..." : "Xác nhận"}
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" icon="delete" disabled={!!busy} onClick={() => setConfirmDeleteId(acc.id)}>
                      Xóa
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {quotaAccounts.length > 0 && (
        <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
          {quotaAccounts.map((acc, idx) => {
            const buckets = Array.isArray(acc.buckets) ? acc.buckets : [];
            return (
              <div key={acc.id ?? idx} className="rounded-lg border border-border bg-sidebar/40 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-text-main">{acc.label || acc.email || `Tài khoản #${acc.id ?? idx + 1}`}</span>
                  {acc.tier !== undefined && acc.tier !== null && (
                    <Badge variant="default" size="sm">Tier {acc.tier}</Badge>
                  )}
                </div>
                {acc.error ? (
                  <p className="mt-1 text-red-500">{acc.error}</p>
                ) : buckets.length === 0 ? (
                  <p className="mt-1 text-text-muted">Không có bucket quota trả về.</p>
                ) : (
                  <div className="mt-2 flex flex-col gap-1.5">
                    {buckets.map((b, bIdx) => {
                      const pct = typeof b.used_percent === "number"
                        ? Math.max(0, Math.min(100, Math.round(b.used_percent)))
                        : (typeof b.used_ratio === "number" ? Math.max(0, Math.min(100, Math.round(b.used_ratio * 100))) : null);
                      const label = b.window || b.kind || b.name || `bucket-${bIdx}`;
                      return (
                        <div key={bIdx} className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-text-muted">
                            <span className="font-mono text-text-main">{label}</span>
                            <span>
                              {b.remaining !== undefined ? `Còn: ${b.remaining}` : ""}
                              {b.capacity !== undefined ? ` / ${b.capacity}` : ""}
                              {pct !== null ? ` (dùng ${pct}%)` : ""}
                              {b.reset_at || b.reset_time ? ` · reset ${formatReset(b.reset_at || b.reset_time)}` : ""}
                            </span>
                          </div>
                          {pct !== null && (
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                              <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {showAdvanced && (
        <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" icon="verified_user" disabled={!healthy || !!busy || cookies.total === 0} onClick={() => act("check-all")}>
              Check all
            </Button>
            <a
              href={state?.adminUrl || "http://127.0.0.1:18083/admin/"}
              target="_blank"
              rel="noreferrer"
              className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
            >
              Admin UI
            </a>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              value={cookieLabel}
              onChange={(e) => setCookieLabel(e.target.value)}
              placeholder="Nhãn tài khoản (tuỳ chọn)"
              className="w-48 rounded-md border border-border bg-background px-2 py-1.5 text-xs focus:border-brand-500 focus:outline-none"
            />
            <Button size="sm" variant="secondary" disabled={!!busy || !cookieText.trim()} onClick={() => act("paste-cookie", { cookie: cookieText, label: cookieLabel })}>
              {busy === "paste-cookie" ? "Đang lưu..." : "Dán cookie"}
            </Button>
          </div>
          <textarea
            value={cookieText}
            onChange={(e) => setCookieText(e.target.value)}
            rows={2}
            placeholder="__Secure-1PSID=...; __Secure-1PSIDTS=..."
            className="w-full rounded-md border border-border bg-background px-2 py-1.5 font-mono text-xs focus:border-brand-500 focus:outline-none"
          />
        </div>
      )}

      {notice && (
        <p role="status" className={`mt-2 text-xs ${notice.ok ? "text-green-500" : "text-red-500"}`}>
          {notice.text}
        </p>
      )}
    </Card>
  );
}
