"use client";

import { useEffect, useState } from "react";

export default function UpdateNotice() {
  const [update, setUpdate] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const response = await fetch("/api/version", {
          headers: { "X-Vela-Check-Update": "1" }, cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted && data.hasUpdate && data.releaseUrl) setUpdate(data);
      } catch { /* A failed update check must not interrupt the dashboard. */ }
    }
    check();
    return () => controller.abort();
  }, []);
  if (!update) return null;
  return (
    <aside role="status" className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2 text-sm">
      <span className="flex-1 basis-56">Đã có Vela <strong>{update.latestVersion}</strong>. Bạn đang dùng {update.currentVersion}.</span>
      <a className="font-semibold text-primary underline" href={update.releaseUrl} target="_blank" rel="noopener noreferrer">Tải bản cập nhật</a>
      <button type="button" className="px-2 py-1 text-text-muted hover:text-text-main" onClick={() => setUpdate(null)}>Để sau</button>
    </aside>
  );
}
