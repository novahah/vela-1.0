// src/app/(dashboard)/dashboard/providers/[id]/OpencodeInfiniteCard.js — live sidecar status & rotation controls.
"use client";

import { useCallback, useEffect, useState } from "react";
import useProviderResource from "../useProviderResource";
import { Card, Badge, Button } from "@/shared/components";
import { infiniteView, watchRetry } from "./infiniteView";

function RetryCountdown({ at, refresh }) {
  const [remaining, setRemaining] = useState("");
  useEffect(() => watchRetry(at, setRemaining, refresh), [at, refresh]);
  return (
    <span role="timer" aria-live="off" className="text-xs font-medium tabular-nums">
      {remaining && `Còn ${remaining}`}
    </span>
  );
}

export default function OpencodeInfiniteCard() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null);

  const readStatus = useCallback(async () => {
    setNotice(null);
    try {
      const res = await fetch("/api/providers/opencode/infinite", { cache: "no-store" });
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }, []);

  const applyStatus = useCallback(data => setState(infiniteView(data)), []);
  const { loading, refreshing, refresh, publish } = useProviderResource(readStatus, applyStatus);

  const act = useCallback(async (action, extra = {}) => {
    setBusy(action === "mode" ? `mode:${extra.mode}` : action);
    setNotice(null);
    try {
      const res = await fetch("/api/providers/opencode/infinite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await res.json();
      if (data?.status) publish(data);
      else if (res.status === 429 || res.status === 409) await refresh();
      else publish(null);
      setNotice(res.ok && data?.ok === true);
    } catch {
      publish(null);
      setNotice(false);
    } finally {
      setBusy("");
    }
  }, [publish, refresh]);

  const view = loading || refreshing || !state ? {
    variant: "neutral", label: "Đang kiểm tra", message: "Đang đọc trạng thái OpenCode Infinite…",
  } : state;
  const { activeMode, retry } = view;
  const locked = !view.ready || !!busy;
  const canRotate = !!view.canRotate && !busy;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div aria-hidden="true" className="inline-flex shrink-0 items-center justify-center w-10 h-10 rounded-full bg-surface-2 text-text-muted">
            <span className="material-symbols-outlined text-[20px]">vpn_lock</span>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold">OpenCode Infinite</p>
              <Badge variant={view.variant} size="sm">{view.label}</Badge>
            </div>
            <p role="status" aria-atomic="true" className="text-xs text-text-muted break-words">
              {view.message}
              {retry && <> Có thể thử lại sớm nhất lúc <time dateTime={retry.iso}>{retry.local}</time>.</>}
              {retry === null && " Chưa rõ thời điểm thử lại."}
            </p>
            {retry && <RetryCountdown at={retry.at} refresh={refresh} />}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" icon="refresh" disabled={loading || refreshing || !!busy} onClick={refresh}>
            Kiểm tra lại
          </Button>
          <Button size="sm" variant="primary" icon="autorenew" disabled={!canRotate} onClick={() => act("rotate")}>
            {busy === "rotate" ? "Đang xoay..." : "Xoay IP"}
          </Button>
          <Button size="sm" variant={activeMode === "WARP" ? "primary" : "secondary"} disabled={locked} onClick={() => act("mode", { mode: "WARP" })}>
            {busy === "mode:WARP" ? "..." : "WARP"}
          </Button>
          <Button size="sm" variant={activeMode === "TOR" ? "primary" : "secondary"} disabled={locked} onClick={() => act("mode", { mode: "TOR" })}>
            {busy === "mode:TOR" ? "..." : "TOR"}
          </Button>
          <Button size="sm" variant="secondary" icon="restart_alt" disabled={locked} onClick={() => act("reset-circuit")}>
            Đặt lại mạch
          </Button>
        </div>
      </div>

      {(view.limits || view.burned != null || view.tor != null) && (
        <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-border pt-3 text-xs text-text-muted">
          {view.limits && <span>Số lần bị giới hạn liên tiếp: {view.limits}</span>}
          {view.burned != null && <span>Đã loại: {view.burned}</span>}
          {view.tor != null && <span>Tuyến Tor: {view.tor ? "khả dụng" : "không khả dụng"}</span>}
        </div>
      )}

      {notice !== null && (
        <p role="status" className={`mt-2 text-xs ${notice ? "text-green-500" : "text-red-500"}`}>
          {notice ? "Đã hoàn tất thao tác." : "Không thể hoàn tất thao tác. Hãy kiểm tra lại trạng thái."}
        </p>
      )}
    </Card>
  );
}
