// src/app/(dashboard)/dashboard/providers/[id]/Web2ApiAccountCard.js — reusable 1-click login, account pool, delete & AGY sync card.
"use client";

import { useCallback, useEffect, useState } from "react";
import useProviderResource from "../useProviderResource";
import { Card, Badge, Button } from "@/shared/components";

export default function Web2ApiAccountCard(props) {
  return <AccountCard key={props.endpoint} {...props} />;
}

function AccountCard({
  endpoint,
  title,
  loginLabel = "Login",
  pastePlaceholder = "Dán cookie / token",
  hint = "Bấm Login 1 lần để tự lấy phiên, import model và sync sang AGY",
}) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [credential, setCredential] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [notice, setNotice] = useState(null);

  const readStatus = useCallback(async () => {
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      const result = await res.json();
      if (!res.ok) return { healthy: false, error: `Không thể đọc trạng thái (HTTP ${res.status}).` };
      return result;
    } catch {
      return { healthy: false, error: `Không gọi được ${endpoint}` };
    }
  }, [endpoint]);

  const { loading, refreshing, refresh, load, publish } = useProviderResource(readStatus, setState);

  useEffect(() => {
    const status = state?.login?.status;
    if (status !== "pending" && status !== "waiting" && status !== "running" && status !== "opening") return;
    const timer = setInterval(async () => {
      const data = await load();
      if (data?.login?.synced) {
        setNotice({ ok: true, text: `Đăng nhập xong — đã tự import ${data?.models?.length ?? 0} model.` });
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
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await res.json();
      if (typeof data?.healthy === "boolean") publish(data);
      const ok = res.ok && data.ok !== false;
      if (action === "browser-login" && ok) {
        setNotice({ ok: true, text: "Đang mở Chromium — đăng nhập xong hệ thống tự lưu phiên và import model." });
      } else if (action === "paste-credential" && ok) {
        setCredential("");
        setNotice({ ok: true, text: `Đã lưu tài khoản và sync ${(data.syncedModels || []).length} model.` });
      } else if (action === "delete-account" && ok) {
        setConfirmDeleteId(null);
        setNotice({ ok: true, text: "Đã xóa tài khoản." });
      } else if (action === "sync-models" && ok) {
        const count = data.syncedModels?.length ?? 0;
        const synced = count > 0 && data.agy?.antigravitySynced === true;
        setNotice({ ok: synced, text: synced ? `Đã đồng bộ ${count} mô hình với AGY.`
          : count ? `Đọc được ${count} mô hình. Chưa xác nhận đồng bộ với AGY.` : "Không có mô hình để đồng bộ." });
      } else if (action === "refresh" && ok) {
        setNotice({ ok: true, text: "Đã làm mới trạng thái & hạn mức." });
      } else if (!ok) {
        setNotice({ ok: false, text: data?.error || "Thao tác thất bại" });
      }
    } catch (e) {
      setNotice({ ok: false, text: e?.message || "Lỗi kết nối" });
    } finally {
      setBusy("");
    }
  }, [endpoint, publish]);

  const healthy = Boolean(state?.healthy);
  const accounts = state?.accounts || { total: 0, healthy: 0, items: [] };
  const models = state?.models || [];
  const loginStatus = state?.login?.status || null;
  const loginActive = loginStatus === "pending" || loginStatus === "waiting" || loginStatus === "running" || loginStatus === "opening";

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className={`inline-flex items-center justify-center w-10 h-10 rounded-full ${healthy ? "bg-blue-500/10 text-blue-500" : "bg-red-500/10 text-red-500"}`}>
            <span className="material-symbols-outlined text-[20px]">auto_awesome</span>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold">{title}</p>
              {loading || refreshing ? (
                <Badge variant="default" size="sm">Checking</Badge>
              ) : healthy ? (
                <Badge variant="success" size="sm">Running</Badge>
              ) : (
                <Badge variant="error" size="sm">Offline</Badge>
              )}
              <Badge variant={accounts.healthy > 0 ? (accounts.healthy < accounts.total ? "warning" : "primary") : (accounts.total > 0 ? "error" : "warning")} size="sm">
                {accounts.total > 0 ? `${accounts.healthy}/${accounts.total} hoạt động` : "Chưa có TK"}
              </Badge>
            </div>
            <p className="text-xs text-text-muted truncate">
              {loading ? "Đang đọc trạng thái…" : !healthy ? "Không nhận được trạng thái dịch vụ Web. Kiểm tra kết nối API riêng trong thẻ Mô hình." : !accounts.healthy ? "Chưa có tài khoản sẵn sàng." : models.length ? `${models.length} mô hình được liệt kê · chưa kiểm tra suy luận` : "Dịch vụ đang chạy nhưng không trả về mô hình."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" icon="refresh" disabled={loading || refreshing || !!busy || loginActive} onClick={refresh}>Kiểm tra lại</Button>
          {loginActive ? (
            <Button size="sm" variant="secondary" icon="close" disabled={!!busy} onClick={() => act("cancel-login")}>
              Hủy
            </Button>
          ) : (
            <>
              <Button size="sm" variant="primary" icon="login" disabled={!healthy || !!busy} onClick={() => act("browser-login")}>
                {busy === "browser-login" ? "Đang mở..." : loginLabel}
              </Button>
              {accounts.total > 0 && (
                <Button size="sm" variant="secondary" icon="add" disabled={!healthy || !!busy} onClick={() => act("browser-login", { newAccount: true })}>
                  Thêm TK
                </Button>
              )}
            </>
          )}
          <Button size="sm" variant="secondary" icon="refresh" disabled={!healthy || !!busy || accounts.total === 0} onClick={() => act("refresh")}>
            {busy === "refresh" ? "Đang tải..." : "Làm mới"}
          </Button>
          <Button size="sm" variant="secondary" icon="sync" disabled={!healthy || !!busy} onClick={() => act("sync-models")}>
            {busy === "sync-models" ? "Đang sync..." : "Sync + AGY"}
          </Button>
          <Button size="sm" variant="ghost" icon={showAdvanced ? "expand_less" : "expand_more"} onClick={() => setShowAdvanced((v) => !v)}>
            Nâng cao
          </Button>
        </div>
      </div>

      {accounts.items.length > 0 && (
        <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
          {accounts.items.map((acc) => {
            const confirming = confirmDeleteId === acc.id;
            const badgeVariant = acc.health === "ok" ? "success" : (acc.health === "disabled" ? "warning" : "error");
            const badgeText = acc.health === "ok" ? "OK" : (acc.health === "disabled" ? "Tắt" : (acc.status || "Lỗi"));
            return (
              <div key={acc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-sidebar/40 px-3 py-2 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-text-main">{acc.label}</span>
                    {acc.plan && <Badge variant="default" size="sm">{acc.plan}</Badge>}
                    <Badge variant={badgeVariant} size="sm">{badgeText}</Badge>
                  </div>
                  {acc.lastError && <p className="mt-0.5 break-words text-red-500">{acc.lastError}</p>}
                </div>
                <div className="flex items-center gap-1.5">
                  {confirming ? (
                    <>
                      <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => setConfirmDeleteId(null)}>Hủy</Button>
                      <Button size="sm" variant="primary" icon="delete" disabled={!!busy} onClick={() => act("delete-account", { id: acc.id })}>
                        {busy === "delete-account" ? "Đang xóa..." : "Xác nhận"}
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" icon="delete" disabled={!!busy} onClick={() => setConfirmDeleteId(acc.id)}>Xóa</Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showAdvanced && (
        <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {state?.adminUrl && (
              <a
                href={state.adminUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
              >
                Admin UI
              </a>
            )}
            <Button size="sm" variant="secondary" disabled={!!busy || !credential.trim()} onClick={() => act("paste-credential", { credential })}>
              {busy === "paste-credential" ? "Đang lưu..." : "Dán thủ công"}
            </Button>
          </div>
          <textarea
            value={credential}
            onChange={(e) => setCredential(e.target.value)}
            rows={2}
            placeholder={pastePlaceholder}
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
