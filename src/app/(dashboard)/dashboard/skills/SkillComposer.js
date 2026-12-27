"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import Card from "@/shared/components/Card";
import { readCatalog } from "../agent-profiles/catalog";
import { errorMessage } from "./library";
import { DRAFT_LIMIT, requestDraft, reviewDraft, saveDraft } from "./composer";

const field = "lg-inset w-full min-w-0 rounded-xl px-3 py-2 text-sm text-text-main focus:outline-primary";

export default function SkillComposer({ t, busy, onSaving, onSaved }) {
  const [catalog, setCatalog] = useState(null);
  const [model, setModel] = useState("");
  const [prompt, setPrompt] = useState("");
  const [previous, setPrevious] = useState("");
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const request = useRef(null);
  const apiKeyField = useRef(null);
  const generating = status === "generating";
  const locked = busy || generating;
  const models = catalog?.models || [];
  let valid = false;
  if (previous) {
    try { reviewDraft(draft); valid = true; } catch { /* Show a format hint while editing. */ }
  }

  useEffect(() => {
    const controller = new AbortController();
    readCatalog(controller.signal).then(data => {
      if (!controller.signal.aborted) setCatalog(data);
    }).catch(() => { if (!controller.signal.aborted) setCatalog({ models: [], partial: true }); });
    return () => { controller.abort(); request.current?.abort(); };
  }, []);

  async function send(event) {
    event.preventDefault();
    if (locked || !prompt.trim() || !model || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setStatus("generating");
    try {
      const next = await requestDraft({ model, prompt, previous, draft, signal: controller.signal, apiKey: apiKeyField.current?.value });
      if (controller.signal.aborted) return;
      setPrevious(prompt.trim());
      setDraft(next);
      setPrompt("");
    } catch (err) {
      if (!controller.signal.aborted) setError(err.skillCode === "access"
        ? t("Chat access denied. Check model permissions and Vela API key requirements.", "Không có quyền trò chuyện. Hãy kiểm tra quyền dùng mô hình và yêu cầu khóa API của Vela.")
        : err.skillCode === "draft" ? t("The reply was not a complete Markdown skill. Try again.", "Mô hình chưa trả về skill Markdown hoàn chỉnh. Hãy thử lại.")
          : t("Could not create the draft. Check the model connection.", "Không tạo được bản nháp. Hãy kiểm tra kết nối mô hình."));
    } finally {
      request.current = null;
      setStatus("");
    }
  }

  async function save(enable) {
    if (locked || !valid) return;
    onSaving(true);
    setStatus(enable ? "enabling" : "saving");
    setError("");
    try {
      setStatus(await saveDraft(draft, enable));
      setPrevious("");
      setDraft("");
      setPrompt("");
      onSaved();
    } catch (err) {
      setStatus("");
      setError(errorMessage(err, t));
    } finally { onSaving(false); }
  }

  return (
    <Card className="space-y-4" padding="sm">
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
          <span aria-hidden="true" className="material-symbols-outlined text-[26px]">edit_note</span>
        </div>
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="font-semibold">{t("Create a skill with AI", "Tạo skill với AI")}</h2>
          <p className="mt-1 text-sm text-text-muted">{t("Describe a task, then review the draft before saving.", "Mô tả việc cần làm, rồi xem và chỉnh bản nháp trước khi lưu.")}</p>
        </div>
        <select className={`${field} sm:max-w-xs`} aria-label={t("Chat model", "Mô hình trò chuyện")} disabled={locked || !models.length}
          value={model} onChange={event => { setModel(event.target.value); setError(""); }}>
          <option value="">{catalog ? t("Choose a model", "Chọn mô hình") : t("Loading models…", "Đang tải mô hình…")}</option>
          {models.map(row => <option key={row.value} value={row.value}>{row.detail || row.value} ({row.value})</option>)}
        </select>
      </div>
      <details className="text-sm">
        <summary className="text-text-muted">Khóa API của Vela (nếu được yêu cầu)</summary>
        <label className="mt-2 block">Khóa Vela cho lần làm việc này
          <input type="password" autoComplete="off" ref={apiKeyField} className={`${field} mt-1`} disabled={locked} placeholder="Không nhập khóa của nhà cung cấp" />
        </label>
        <p className="mt-1 text-xs text-text-muted">Chỉ dùng để xác thực với Vela. Khóa không được lưu trong kỹ năng. <Link href="/dashboard/endpoint" className="underline">Quản lý khóa</Link></p>
      </details>
      {catalog && (!models.length || catalog.partial) && <p role="status" className="text-sm text-text-muted">
        {catalog.partial ? t("Could not load all models.", "Không tải được đầy đủ danh sách mô hình.") : t("No chat models available.", "Chưa có mô hình trò chuyện.")} {" "}
        <Link className="text-primary hover:underline" href="/dashboard/providers">{t("Check connections", "Kiểm tra kết nối")}</Link>
      </p>}
      {previous && <div className="space-y-2">
        <p className="ms-auto max-h-28 w-fit max-w-[90%] overflow-y-auto whitespace-pre-wrap break-words rounded-2xl bg-primary/10 px-4 py-2 text-sm">{previous}</p>
        <label className="block space-y-2 text-sm font-medium">
          <span>{t("AI draft · Edit Markdown", "Bản nháp AI · Chỉnh sửa Markdown")} · {draft.length} / {DRAFT_LIMIT}</span>
          <textarea rows={11} className={`${field} block resize-y font-mono font-normal`} value={draft} maxLength={DRAFT_LIMIT} disabled={locked}
            onChange={event => { setDraft(event.target.value); setError(""); }} />
        </label>
        {!valid && <p role="alert" className="text-xs text-danger">{t("Keep the four header lines (---, name:, description:, ---) and a non-empty body. Use a name up to 128 characters without slashes and a description up to 512.", "Giữ 4 dòng đầu (---, name:, description:, ---) và phần hướng dẫn bên dưới. Tên tối đa 128 ký tự, không có dấu gạch chéo. Mô tả tối đa 512 ký tự.")}</p>}
        <p className="text-xs leading-relaxed text-text-muted">{t("Only enable instructions you trust. Enabling Auto Skill can send this skill and prior selections in full to the model provider when they match.", "Chỉ bật hướng dẫn bạn tin cậy. Khi bật Auto Skill, Vela có thể gửi toàn văn skill này và các skill đã chọn trước đó cho nhà cung cấp mô hình khi phù hợp.")}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={locked} onClick={() => { setPrevious(""); setDraft(""); setPrompt(""); setError(""); }}>{t("Discard draft", "Bỏ bản nháp")}</Button>
          <Button variant="secondary" disabled={locked || !valid} loading={status === "saving"} onClick={() => save(false)}>{t("Save only", "Chỉ lưu")}</Button>
          <Button icon="check" disabled={locked || !valid} loading={status === "enabling"} onClick={() => save(true)}>{t("Save & enable Auto Skill", "Lưu và bật Auto Skill")}</Button>
        </div>
      </div>}
      <form className="space-y-2" onSubmit={send}>
        <textarea className={`${field} block resize-y`} rows={previous ? 2 : 3} maxLength={4000} disabled={locked}
          aria-label={previous ? t("Request changes", "Yêu cầu chỉnh sửa") : t("Describe your skill", "Mô tả skill")}
          placeholder={previous ? t("What should change?", "Bạn muốn AI chỉnh gì? Ví dụ: Thêm mẫu kết quả dạng bảng.") : t("Example: Summarize meetings with decisions, owners and deadlines.", "Ví dụ: Tóm tắt cuộc họp, liệt kê quyết định, người phụ trách và thời hạn.")}
          value={prompt} onChange={event => { setPrompt(event.target.value); setError(""); }} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <p className="min-w-0 flex-1 basis-64 text-xs leading-relaxed text-text-muted">{t("The selected model receives your request and current draft. Do not include secrets.", "Mô hình đã chọn sẽ nhận yêu cầu và bản nháp hiện tại. Không nhập thông tin bí mật.")}</p>
          {generating && <Button variant="ghost" onClick={() => request.current?.abort()}>{t("Stop", "Dừng")}</Button>}
          <Button type="submit" icon="send" loading={generating} disabled={locked || !model || !prompt.trim()}>
            {generating ? t("Drafting…", "Đang soạn…") : previous ? t("Revise with AI", "Nhờ AI chỉnh sửa") : t("Create draft", "Tạo bản nháp")}
          </Button>
        </div>
      </form>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {status === "partial" && <p role="alert" className="text-sm text-warning">{t("Saved. Check the Auto Skill selection below; activation could not be confirmed.", "Đã lưu vào thư viện nhưng chưa xác nhận được việc bật skill. Hãy kiểm tra mục Auto Skill bên dưới.")}</p>}
      {(status === "saved" || status === "enabled") && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{status === "enabled" ? t("Saved and selected. Try a sample request below.", "Đã lưu và chọn skill. Hãy thử yêu cầu mẫu trong mục Auto Skill bên dưới.") : t("Saved to your library.", "Đã lưu vào thư viện.")}</p>}
    </Card>
  );
}
