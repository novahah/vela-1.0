// src/app/(dashboard)/dashboard/quota/GeminiWebGoQuotaSection.js — Gemini Web (Go) quota cards inside Theo dõi hạn mức.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Card, Badge, Button } from "@/shared/components";
import QuotaProgressBar from "../usage/components/ProviderLimits/QuotaProgressBar";

const WINDOW_LABELS = {
  "5h": "Hạn mức 5 giờ",
  weekly: "Hạn mức tuần",
};

export default function GeminiWebGoQuotaSection() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const loadQuota = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch("/api/providers/gemini-web2api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "quota" }),
        cache: "no-store",
      });
      const json = await res.json();
      setData(json);
    } catch {
      setData({ healthy: false, error: "Không tải được hạn mức Gemini Web (Go)" });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadQuota(false);
  }, [loadQuota]);

  const deleteAccount = useCallback(async (id) => {
    setDeletingId(id);
    try {
      const res = await fetch("/api/providers/gemini-web2api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete-cookie", id }),
        cache: "no-store",
      });
      if (res.ok) {
        setConfirmDeleteId(null);
        await loadQuota(true);
      }
    } finally {
      setDeletingId(null);
    }
  }, [loadQuota]);

  const accounts = Array.isArray(data?.quota?.accounts) ? data.quota.accounts : [];
  const okCount = accounts.filter((a) => !a.error).length;
  const healthy = Boolean(data?.healthy);

  return (
    <div className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[20px] text-primary">auto_awesome</span>
          <h2 className="text-lg font-semibold text-text-main">Gemini Web (Go)</h2>
          <Badge variant={healthy ? (okCount < accounts.length ? "warning" : "success") : "error"} size="sm">
            {healthy ? `${okCount}/${accounts.length} hoạt động` : "Offline"}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/dashboard/providers/openai-compatible-chat-cb7d8dc7-cfa8-4664-bb40-1dbfb0a1591b"
            className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
          >
            Quản lý tài khoản
          </Link>
          <Button
            size="sm"
            variant="secondary"
            icon="refresh"
            disabled={loading || refreshing}
            onClick={() => loadQuota(true)}
          >
            {refreshing ? "Đang tải..." : "Làm mới"}
          </Button>
        </div>
      </div>

      {loading ? (
        <Card>
          <p className="text-sm text-text-muted">Đang lấy hạn mức live từ Google Gemini...</p>
        </Card>
      ) : !healthy ? (
        <Card>
          <p className="text-sm text-red-500">{data?.error || "Service gemini-web2api chưa chạy."}</p>
        </Card>
      ) : accounts.length === 0 ? (
        <Card>
          <p className="text-sm text-text-muted">
            Chưa có tài khoản cookie nào (đang chạy ẩn danh). Bấm{" "}
            <Link href="/dashboard/providers/openai-compatible-chat-cb7d8dc7-cfa8-4664-bb40-1dbfb0a1591b" className="text-primary underline">
              Login Google
            </Link>{" "}
            để theo dõi hạn mức 5 giờ và tuần.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {accounts.map((acc, idx) => {
            const buckets = Array.isArray(acc.buckets) ? acc.buckets : [];
            const quotaBuckets = buckets.filter((b) => typeof b.capacity === "number" && b.capacity > 0);
            const creditsBucket = buckets.find((b) => b.window === "overage_credits");
            return (
              <Card key={acc.id ?? idx}>
                <div className="mb-4 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="material-symbols-outlined text-[18px] text-blue-500">account_circle</span>
                    <span className="truncate text-sm font-semibold text-text-main">
                      {acc.label || acc.email || `Tài khoản #${acc.id ?? idx + 1}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {acc.tier !== undefined && acc.tier !== null && acc.tier >= 0 && (
                      <Badge variant="primary" size="sm">Tier {acc.tier}</Badge>
                    )}
                    {creditsBucket && creditsBucket.remaining !== undefined && (
                      <Badge variant="info" size="sm">Credits: {creditsBucket.remaining}</Badge>
                    )}
                  </div>
                </div>

                {acc.error ? (
                  <div className="space-y-2">
                    <p className="text-xs text-red-500">
                      {/OSID/i.test(acc.error) ? "Thiếu cookie OSID — hãy xóa tài khoản này và đăng nhập lại (chờ trang Gemini tải xong). " : ""}
                      {acc.error}
                    </p>
                    <div className="flex items-center gap-1.5">
                      {confirmDeleteId === acc.id ? (
                        <>
                          <Button size="sm" variant="secondary" disabled={deletingId === acc.id} onClick={() => setConfirmDeleteId(null)}>
                            Hủy
                          </Button>
                          <Button size="sm" variant="primary" icon="delete" disabled={deletingId === acc.id} onClick={() => deleteAccount(acc.id)}>
                            {deletingId === acc.id ? "Đang xóa..." : "Xác nhận xóa"}
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" variant="secondary" icon="delete" disabled={deletingId !== null} onClick={() => setConfirmDeleteId(acc.id)}>
                          Xóa tài khoản
                        </Button>
                      )}
                    </div>
                  </div>
                ) : quotaBuckets.length === 0 ? (
                  <p className="text-xs text-text-muted">Không có hạn mức bucket nào trả về.</p>
                ) : (
                  <div className="space-y-4">
                    {quotaBuckets.map((b, bIdx) => {
                      const total = Number(b.capacity) || 0;
                      const remainingVal = Number(b.remaining ?? 0);
                      const used = Math.max(0, total - remainingVal);
                      const remainingPct = total > 0
                        ? Math.max(0, Math.min(100, Math.round((remainingVal / total) * 100)))
                        : 0;
                      const resetIso = b.resets_at
                        ? new Date(typeof b.resets_at === "number" && b.resets_at < 1e12 ? b.resets_at * 1000 : b.resets_at).toISOString()
                        : null;
                      return (
                        <QuotaProgressBar
                          key={bIdx}
                          label={WINDOW_LABELS[b.window] || b.window || `Bucket ${bIdx + 1}`}
                          percentage={remainingPct}
                          used={used}
                          total={total}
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
