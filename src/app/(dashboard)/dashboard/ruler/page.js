"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { onLocaleChange } from "@/i18n/runtime";
import { getPreferredLocale } from "@/i18n/preference";
import { emptyRuler, parseRuler } from "@/lib/ruler.js";
import Button from "@/shared/components/Button";
import Card from "@/shared/components/Card";
import Toggle from "@/shared/components/Toggle";
import { CardSkeleton } from "@/shared/components/Loading";
import Instructions from "../agent-profiles/Instructions";

export default function RulerPage() {
  const locale = useSyncExternalStore(onLocaleChange, getPreferredLocale, () => "vi");
  const t = (en, vi) => locale === "vi" ? vi : en;
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch("/api/settings", { cache: "no-store", signal: controller.signal });
        if (!res.ok) throw new Error();
        const data = await res.json();
        const { config } = parseRuler(data.ruler === undefined ? emptyRuler() : data.ruler);
        if (!config) throw new Error();
        if (!controller.signal.aborted) { setSaved(config); setDraft(config); }
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true);
      }
    }
    load();
    return () => controller.abort();
  }, [reload]);
  const dirty = draft?.text !== saved?.text || draft?.enabled !== saved?.enabled;
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  if (loadFailed) return <div role="alert" className="v-empty">
    {t("Could not read Ruler settings.", "Không đọc được cấu hình Ruler.")} {" "}
    <Button onClick={() => { setLoadFailed(false); setReload(n => n + 1); }}>{t("Retry", "Thử lại")}</Button>
  </div>;
  if (!draft) return <CardSkeleton />;
  const { error } = parseRuler(draft);
  function change(value) { setNotice(""); setFailed(false); setDraft(value); }
  async function save() {
    if (saving || error || !dirty) return;
    setSaving(true); setNotice(""); setFailed(false);
    try {
      const res = await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ruler: draft }) });
      const data = await res.json();
      if (!res.ok || data.ruler?.text !== draft.text || data.ruler?.enabled !== draft.enabled) throw new Error();
      setSaved(draft);
      setNotice(t("Saved. Changes apply to the next request.", "Đã lưu. Thay đổi áp dụng từ yêu cầu tiếp theo."));
    } catch {
      setFailed(true);
      setNotice(t("Save failed. Your draft is still here.", "Không lưu được. Bản nháp vẫn được giữ lại."));
    } finally { setSaving(false); }
  }
  return <div className="v-hub max-w-4xl mx-auto w-full">
    <Card>
      <fieldset className="min-w-0 space-y-5" disabled={saving}>
        <div className="v-toolbar gap-4">
          <div><h2>{t("Global chat rules", "Quy tắc cho mọi cuộc trò chuyện")}</h2>
            <span>{saved.enabled ? t("Active on all chat models", "Đang áp dụng cho tất cả mô hình chat") : t("Not active", "Chưa áp dụng")}</span>
          </div>
          <Toggle title={t("Enable Ruler", "Bật Ruler")} checked={draft.enabled} onChange={enabled => change({ ...draft, enabled })} />
        </div>
        <Instructions t={t} label={t("Rules (Markdown)", "Nội dung Ruler (Markdown)")} markdown rows={13} value={draft.text}
          placeholder={t("Example: Explain any assumptions and report the tests you ran.", "Ví dụ: Trả lời bằng tiếng Việt. Nêu rõ giả định và những kiểm thử đã chạy.")}
          onChange={text => change({ ...draft, text })} />
        <p className="text-sm text-text-muted leading-relaxed">{t("Vela adds these instructions to each chat request, alongside the model profile and skills. Do not include secrets. The provider controls the final answer.", "Vela gửi quy tắc cùng hồ sơ và kỹ năng ở mỗi lượt chat, kể cả khi đổi mô hình. Không nhập mật khẩu hay khóa API. Mức độ tuân thủ phụ thuộc vào mô hình.")}</p>
        <div className="v-toolbar gap-3 border-t border-border pt-4">
          <span className={`text-sm ${error || failed ? "text-danger" : "text-text-muted"}`} role={error || failed ? "alert" : "status"}>
            {error || notice || (dirty ? t("Unsaved changes", "Có thay đổi chưa lưu") : "")}
          </span>
          <div className="v-actions ms-auto">
            <Button variant="ghost" disabled={!dirty || saving} onClick={() => change(saved)}>{t("Discard changes", "Hoàn tác")}</Button>
            <Button icon="save" loading={saving} disabled={!dirty || !!error} onClick={save}>{t("Save rules", "Lưu quy tắc")}</Button>
          </div>
        </div>
      </fieldset>
    </Card>
  </div>;
}
