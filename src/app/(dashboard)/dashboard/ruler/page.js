"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { onLocaleChange } from "@/i18n/runtime";
import { getPreferredLocale } from "@/i18n/preference";
import { parseRuler } from "@/lib/ruler.js";
import Button from "@/shared/components/Button";
import Card from "@/shared/components/Card";
import Toggle from "@/shared/components/Toggle";
import { CardSkeleton } from "@/shared/components/Loading";
import Instructions from "../agent-profiles/Instructions";
import { guardRulerDraft, readRuler, sameRuler, saveRuler } from "./editor";
import RulerPreview from "./RulerPreview";

export default function RulerPage() {
  const locale = useSyncExternalStore(onLocaleChange, getPreferredLocale, () => "vi");
  const t = (en, vi) => locale === "vi" ? vi : en;
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState("");
  const [preview, setPreview] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const config = await readRuler(controller.signal);
        if (!controller.signal.aborted) { setSaved(config); setDraft(config); }
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true);
      }
    }
    load();
    return () => controller.abort();
  }, [reload]);
  const stale = conflict === "stale";
  const dirty = stale || !sameRuler(draft, saved);
  const leaveMessage = t("Leave and discard unsaved Ruler changes?", "Rời trang và bỏ các thay đổi Ruler chưa lưu?");
  useEffect(() => {
    if (dirty) return guardRulerDraft(leaveMessage);
  }, [dirty, leaveMessage]);
  if (loadFailed) return <div role="alert" className="v-empty">
    {t("Could not read Ruler settings.", "Không đọc được cấu hình Ruler.")} {" "}
    <Button onClick={() => { setLoadFailed(false); setReload(n => n + 1); }}>{t("Retry", "Thử lại")}</Button>
  </div>;
  if (!draft) return <div role="status">
    <span className="sr-only">{t("Loading Ruler…", "Đang tải Ruler…")}</span>
    <CardSkeleton />
  </div>;
  const { error } = parseRuler(draft);
  const validation = error && t(draft.enabled && !draft.text.trim() && draft.text.length <= 65536
    ? "Enter rules before enabling Ruler." : "Use up to 65,536 characters without NUL characters.", error);
  const review = conflict === "review" && dirty;
  function change(fields) {
    setNotice("");
    setDraft(current => ({ ...current, ...fields }));
  }
  function discard() {
    if (!window.confirm(t("Discard this draft and restore the saved rules?", "Bỏ bản nháp và khôi phục quy tắc đã lưu?"))) return;
    setConflict("");
    change(saved);
  }
  async function compareLatest() {
    if (busy || !stale) return;
    setBusy(true);
    setNotice("");
    try {
      const latest = await readRuler();
      setSaved(latest);
      setConflict(sameRuler(latest, draft) ? "" : "review");
      setPreview(true);
    } catch {
      setNotice("refreshFailed");
    } finally { setBusy(false); }
  }
  async function save() {
    if (busy || error || !dirty || stale) return;
    if (review && !window.confirm(t("Replace the latest saved rules with this draft?", "Thay bản mới nhất đã lưu bằng bản nháp này?"))) return;
    setBusy(true);
    setNotice("");
    try {
      if (await saveRuler(draft, saved) === "conflict") {
        setConflict("stale");
        return;
      }
      setSaved(draft);
      setConflict("");
      setNotice("saved");
    } catch {
      setNotice("failed");
    } finally { setBusy(false); }
  }
  return <div data-i18n-skip="true" className="v-hub max-w-4xl mx-auto w-full">
    <Card>
      <fieldset className="min-w-0 space-y-5" disabled={busy} aria-busy={busy} aria-labelledby="ruler-heading">
        <div className="v-toolbar gap-4">
          <div><h2 id="ruler-heading">{t("Global chat rules", "Quy tắc cho mọi cuộc trò chuyện")}</h2>
            <p role="status" className={`v-status ${!stale && saved.enabled ? "ok" : "text-text-muted"}`}>
              {stale ? t("Saved rules changed elsewhere", "Quy tắc đã được sửa ở nơi khác") : saved.enabled
                ? t("Saved: active on all chat models", "Bản đã lưu: đang bật cho mọi mô hình chat")
                : t("Saved: off", "Bản đã lưu: đang tắt")}
            </p>
          </div>
          <Toggle label={t("Enable Ruler on save", "Bật Ruler khi lưu")} checked={draft.enabled} onChange={enabled => change({ enabled })} />
        </div>
        <Instructions t={t} label={t("Rules (Markdown)", "Nội dung Ruler (Markdown)")} markdown rows={13} value={draft.text}
          placeholder={t("Example: Explain any assumptions and report the tests you ran.", "Ví dụ: Trả lời bằng tiếng Việt. Nêu rõ giả định và những kiểm thử đã chạy.")}
          onChange={text => change({ text })} />
        {validation && <p role="alert" className="text-sm text-danger">{validation}</p>}
        {stale && <div className="v-toolbar gap-3">
          <p role="alert" className="text-sm text-danger">{notice === "refreshFailed"
            ? t("Could not load the latest rules. Your draft is safe. Try again.", "Không tải được bản mới nhất. Bản nháp vẫn còn. Hãy thử lại.")
            : t("Your draft was not saved. Compare the latest rules before saving again.", "Bản nháp chưa được lưu. Hãy so sánh với bản mới nhất trước khi lưu lại.")}</p>
          <Button variant="secondary" loading={busy} onClick={compareLatest}>{t("Load and compare", "Tải bản mới để so sánh")}</Button>
        </div>}
        {review && <p role="status" className="text-sm">{t("Review both versions. Saving replaces the latest rules.", "Hãy kiểm tra cả hai bản. Khi lưu, bản nháp sẽ thay thế bản mới nhất.")}</p>}
        <div className="space-y-3">
          <Button variant="secondary" aria-expanded={preview} aria-controls="ruler-preview" onClick={() => setPreview(!preview)}>
            {preview ? t("Hide preview", "Ẩn bản xem trước") : t("Preview rules", "Xem trước quy tắc")}
          </Button>
          <div id="ruler-preview" hidden={!preview}>
            {preview && <RulerPreview draft={draft} saved={!stale && dirty ? saved : null} t={t} />}
          </div>
        </div>
        <p className="text-sm text-text-muted leading-relaxed">{t("When enabled, Vela adds these instructions to each chat request, alongside the model profile and skills. Do not include secrets. The provider controls the final answer.", "Khi bật, Vela gửi quy tắc cùng hồ sơ và kỹ năng ở mỗi lượt chat, kể cả khi đổi mô hình. Không nhập mật khẩu hay khóa API. Mức độ tuân thủ phụ thuộc vào mô hình.")}</p>
        <div className="v-toolbar gap-3 border-t border-border pt-4">
          <span className={`text-sm ${notice === "failed" ? "text-danger" : "text-text-muted"}`} role={notice === "failed" ? "alert" : "status"}>
            {notice === "failed" ? t("Save not confirmed. Your draft is still here.", "Chưa xác nhận được việc lưu. Bản nháp vẫn còn.")
              : notice === "saved" ? t("Saved. Changes apply to the next chat request.", "Đã lưu. Thay đổi áp dụng từ lượt chat tiếp theo.")
              : dirty ? t("Unsaved changes", "Có thay đổi chưa lưu") : ""}
          </span>
          <div className="v-actions ms-auto">
            <Button variant="ghost" disabled={!dirty || stale} onClick={discard}>{t("Discard changes", "Bỏ thay đổi")}</Button>
            <Button icon="save" loading={busy && !stale} disabled={!dirty || !!error || stale} onClick={save}>{t("Save rules", "Lưu quy tắc")}</Button>
          </div>
        </div>
      </fieldset>
    </Card>
  </div>;
}
