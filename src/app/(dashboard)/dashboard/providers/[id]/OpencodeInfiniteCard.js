// src/app/(dashboard)/dashboard/providers/[id]/OpencodeInfiniteCard.js — live sidecar status & rotation controls.
"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, Badge, Button } from "@/shared/components";

export default function OpencodeInfiniteCard() {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/providers/opencode/infinite", { cache: "no-store" });
      const data = await res.json();
      setState(data);
    } catch {
      setState({ healthy: false, status: { ok: false, message: "Request failed" } });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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
      setState(data);
      const ok = res.ok && data.ok !== false;
      const detail = data?.result?.ip
        ? `Exit IP: ${data.result.ip}`
        : data?.result?.message || data?.error || (ok ? "Done" : "Failed");
      setNotice({ ok, text: detail });
    } catch (e) {
      setNotice({ ok: false, text: e?.message || "Action failed" });
    } finally {
      setBusy("");
    }
  }, []);

  const st = state?.status || {};
  const circuit = state?.circuit || {};
  const healthy = Boolean(state?.healthy);
  const activeMode = String(st.active || st.mode || "").toUpperCase();

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className={`inline-flex items-center justify-center w-10 h-10 rounded-full ${healthy ? "bg-green-500/10 text-green-500" : "bg-red-500/10 text-red-500"}`}>
            <span className="material-symbols-outlined text-[20px]">vpn_lock</span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold">OpenCode Infinite</p>
              {loading ? (
                <Badge variant="default" size="sm">Checking</Badge>
              ) : healthy ? (
                <Badge variant="success" size="sm">Running</Badge>
              ) : (
                <Badge variant="error" size="sm">Offline</Badge>
              )}
              {circuit.open && (
                <Badge variant="warning" size="sm">Cooldown</Badge>
              )}
            </div>
            <p className="text-xs text-text-muted truncate">
              {healthy
                ? `${activeMode || "ACTIVE"} · ${st.ip || "no IP"} · ${state?.gateUrl || "http://127.0.0.1:18120"}`
                : (st.message || "Sidecar not reachable on 127.0.0.1:18130")}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" icon="refresh" disabled={loading || !!busy} onClick={load}>
            Refresh
          </Button>
          <Button size="sm" variant="primary" icon="autorenew" disabled={!healthy || !!busy} onClick={() => act("rotate")}>
            {busy === "rotate" ? "Rotating..." : "Rotate IP"}
          </Button>
          <Button size="sm" variant={activeMode === "WARP" ? "primary" : "secondary"} disabled={!healthy || !!busy} onClick={() => act("mode", { mode: "WARP" })}>
            {busy === "mode:WARP" ? "..." : "WARP"}
          </Button>
          <Button size="sm" variant={activeMode === "TOR" ? "primary" : "secondary"} disabled={!healthy || !!busy} onClick={() => act("mode", { mode: "TOR" })}>
            {busy === "mode:TOR" ? "..." : "TOR"}
          </Button>
          <Button size="sm" variant="secondary" icon="restart_alt" disabled={!!busy} onClick={() => act("reset-circuit")}>
            Reset Circuit
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-border pt-3 text-xs text-text-muted">
        <span>Gate: <code className="font-mono text-text-main">{state?.gateUrl || "—"}</code></span>
        <span>Control: <code className="font-mono text-text-main">{state?.controlUrl || "—"}</code></span>
        <span>Circuit: <code className="font-mono text-text-main">{circuit.streak ?? 0}/{circuit.threshold ?? 6}</code></span>
        <span>Burned: <code className="font-mono text-text-main">{st.burned ?? 0}</code></span>
        {st.routes?.tor !== undefined && (
          <span>Tor route: <code className="font-mono text-text-main">{st.routes.tor ? "ready" : "unavailable"}</code></span>
        )}
      </div>

      {notice && (
        <p role="status" className={`mt-2 text-xs ${notice.ok ? "text-green-500" : "text-red-500"}`}>
          {notice.text}
        </p>
      )}
    </Card>
  );
}
