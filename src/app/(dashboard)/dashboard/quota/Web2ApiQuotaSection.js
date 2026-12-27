// src/app/(dashboard)/dashboard/quota/Web2ApiQuotaSection.js — reusable quota section for Claude Web & ChatGPT Web (Go).
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Card, Badge, Button } from "@/shared/components";
import QuotaProgressBar from "../usage/components/ProviderLimits/QuotaProgressBar";

const WINDOW_LABELS = {
  five_hour: "Hạn mức 5 giờ",
  "5h": "Hạn mức 5 giờ",
  seven_day: "Hạn mức tuần",
  weekly: "Hạn mức tuần",
  quota: "Hạn mức tài khoản",
  daily_images: "Ảnh hôm nay",
};

export default function Web2ApiQuotaSection({ endpoint, title, manageHref = "/dashboard/providers", loginHint }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch(endpoint, isRefresh
        ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "refresh" }), cache: "no-store" }
        : { cache: "no-store" });
      setData(await res.json());
    } catch {
      setData({ healthy: false, error: `Không tải được hạn mức ${title}` });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [endpoint, title]);

  useEffect(() => {
    load(false);
  }, [load]);

  const accounts = Array.isArray(data?.accounts?.items) ? data.accounts.items : [];
  const healthy = Boolean(data?.healthy);
  const okCount = accounts.filter((a) => a.health === "ok").length;

  return (
    <div className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[20px] text-primary">auto_awesome</span>
          <h2 className="text-lg font-semibold text-text-main">{title}</h2>
          <Badge variant={healthy ? (okCount < accounts.length ? "warning" : "success") : "error"} size="sm">
            {healthy ? `${okCount}/${accounts.length} hoạt động` : "Offline"}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Link href={manageHref} className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-black/[0.03] dark:hover:bg-white/[0.03]">
            Quản lý tài khoản
          </Link>
          <Button size="sm" variant="secondary" icon="refresh" disabled={loading || refreshing} onClick={() => load(true)}>
            {refreshing ? "Đang tải..." : "Làm mới"}
          </Button>
        </div>
      </div>

      {loading ? (
        <Card><p className="text-sm text-text-muted">Đang tải hạn mức {title}...</p></Card>
      ) : !healthy ? (
        <Card><p className="text-sm text-red-500">{data?.error || `Service ${title} chưa chạy.`}</p></Card>
      ) : accounts.length === 0 ? (
        <Card><p className="text-sm text-text-muted">{loginHint}</p></Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {accounts.map((acc) => {
            const windows = Array.isArray(acc.windows) ? acc.windows : [];
            return (
              <Card key={acc.id}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="material-symbols-outlined text-[18px] text-blue-500">account_circle</span>
                    <span className="truncate text-sm font-semibold text-text-main">{acc.label}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {acc.plan && <Badge variant="primary" size="sm">{acc.plan}</Badge>}
                    <Badge variant={acc.health === "ok" ? "success" : "error"} size="sm">{acc.health === "ok" ? "OK" : acc.status}</Badge>
                  </div>
                </div>
                {acc.lastError && <p className="mb-2 text-xs text-red-500">{acc.lastError}</p>}
                {windows.length === 0 ? (
                  <p className="text-xs text-text-muted">Chưa có cửa sổ hạn mức trả về (sẽ cập nhật sau lượt chat đầu tiên).</p>
                ) : (
                  <div className="space-y-4">
                    {windows.map((w, idx) => {
                      const resetIso = w.resetsAt
                        ? new Date(typeof w.resetsAt === "number" && w.resetsAt < 1e12 ? w.resetsAt * 1000 : w.resetsAt).toISOString()
                        : null;
                      if (typeof w.total === "number" && w.total > 0) {
                        const pct = Math.max(0, Math.min(100, Math.round((Number(w.remaining ?? 0) / w.total) * 100)));
                        return (
                          <QuotaProgressBar
                            key={idx}
                            label={WINDOW_LABELS[w.window] || w.window}
                            percentage={pct}
                            used={Number(w.used ?? 0)}
                            total={w.total}
                            resetTime={resetIso}
                          />
                        );
                      }
                      const util = typeof w.utilization === "number" ? (w.utilization <= 1 ? w.utilization * 100 : w.utilization) : 0;
                      const remainPct = Math.max(0, Math.min(100, Math.round(100 - util)));
                      return (
                        <QuotaProgressBar
                          key={idx}
                          label={WINDOW_LABELS[w.window] || w.window}
                          percentage={remainPct}
                          used={Math.round(util)}
                          total={100}
                          resetTime={resetIso}
                        />
                      );
                    })}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
