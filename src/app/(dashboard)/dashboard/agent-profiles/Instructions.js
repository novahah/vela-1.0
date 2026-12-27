// dashboard/agent-profiles/Instructions.js — local text and Markdown editor.
import { useId, useRef } from "react";
import Button from "@/shared/components/Button";
import { useNotificationStore } from "@/store/notificationStore";
import { readMarkdown, TEXT_LIMIT } from "./editor";

export function CopyButton({ value, label, t }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      useNotificationStore.getState().success(t("Copied to clipboard", "Đã sao chép"));
    } catch {
      useNotificationStore.getState().error(t("Clipboard unavailable. Select and copy the text manually.", "Không thể truy cập bộ nhớ tạm. Hãy chọn và sao chép văn bản theo cách thủ công."));
    }
  };
  return (
    <button type="button" className="lg-btn flex size-8 shrink-0 items-center justify-center rounded-full text-text-muted hover:bg-surface-3 hover:text-text-main disabled:opacity-40"
      onClick={copy} disabled={!value} title={label} aria-label={label}>
      <span aria-hidden="true" className="material-symbols-outlined text-[17px]">content_copy</span>
    </button>
  );
}

function exportMarkdown(text) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  link.download = "AGENTS.md";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function Instructions({ t, label, value, onChange, placeholder, markdown = false, rows }) {
  const id = useId();
  const tooLong = value.length > TEXT_LIMIT;
  const picker = useRef(null);
  const textarea = useRef(null);
  async function importMarkdown(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const result = await readMarkdown(file);
    // Never apply a late read to another profile, or overwrite edits made while reading.
    if (picker.current !== input || input.matches(":disabled")) return;
    const notices = useNotificationStore.getState();
    if (result.error) {
      notices.error(result.error === "length"
        ? t("Maximum: 65,536 characters.", "Tệp không được vượt quá 65.536 ký tự.")
        : t("Choose a non-empty UTF-8 Markdown file.", "Chọn tệp Markdown UTF-8 có nội dung."));
      return;
    }
    const current = textarea.current.value;
    if (current.trim() && !window.confirm(t("Replace the current Markdown draft?", "Thay nội dung Markdown đang chỉnh sửa bằng tệp này?"))) return;
    onChange(result.text);
    notices.success(t("Imported into the draft.", "Đã nhập vào bản nháp. Hãy lưu thay đổi."));
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <label htmlFor={id} className="text-sm font-semibold">{label}</label>
        <div className="flex flex-wrap items-center gap-0.5">
          {markdown && <>
            <input hidden type="file" ref={picker} accept=".md,.markdown" onChange={importMarkdown} />
            <Button size="sm" variant="ghost" icon="upload_file" className="px-2" onClick={() => picker.current.click()}>
              {t("Import .md", "Nhập .md")}
            </Button>
            <Button size="sm" variant="ghost" icon="download" className="px-2" disabled={!value} onClick={() => exportMarkdown(value)}>
              {t("Export .md", "Xuất .md")}
            </Button>
          </>}
          <CopyButton value={value} label={`${t("Copy", "Sao chép")} ${label}`} t={t} />
        </div>
      </div>
      <textarea ref={textarea} id={id} rows={rows} value={value} placeholder={placeholder} spellCheck={false}
        aria-invalid={tooLong} aria-describedby={`${id}-hint`}
        className={`block w-full resize-y p-3.5 text-base leading-relaxed sm:text-sm ${markdown ? "font-mono" : ""}`}
        onChange={event => onChange(event.target.value)} />
      <div id={`${id}-hint`} className="flex flex-wrap items-baseline justify-between gap-1 text-xs text-text-muted">
        {markdown && <span>{t("Import or paste the content, not a file path.", "Nhập tệp hoặc dán nội dung, không nhập đường dẫn.")}</span>}
        <span className={`ms-auto tabular-nums ${tooLong ? "text-danger" : ""}`}>{value.length} / {TEXT_LIMIT}</span>
      </div>
    </div>
  );
}
