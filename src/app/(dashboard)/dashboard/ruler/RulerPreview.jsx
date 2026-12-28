import React from "react";

// Display the literal instructions, including Markdown links and HTML, without resolving them.
export default function RulerPreview({ draft, saved, t }) {
  function panel(label, rules) {
    return <div className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold">{label} · {rules.enabled ? t("On", "Bật") : t("Off", "Tắt")}</h3>
      {rules.text ? (
        <pre aria-label={label} tabIndex={0} translate="no" dir="auto"
          className="max-h-60 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-xl border border-border bg-surface-2 p-3 text-sm leading-relaxed">
          {rules.text}
        </pre>
      ) : <p className="text-sm text-text-muted">{t("No rules yet.", "Chưa có quy tắc.")}</p>}
    </div>;
  }
  return <div data-i18n-skip="true" className="space-y-3">
    <p className="text-sm text-text-muted">{t("Plain text only. This preview sends nothing to a model.", "Chỉ xem văn bản gốc trên máy, không gửi đến mô hình.")}</p>
    <div className={`grid gap-4 ${saved ? "sm:grid-cols-2" : ""}`}>
      {saved && panel(t("Saved rules", "Bản đã lưu"), saved)}
      {panel(t("Draft", "Bản nháp"), draft)}
    </div>
  </div>;
}
