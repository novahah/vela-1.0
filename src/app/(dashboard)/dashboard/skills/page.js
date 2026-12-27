// dashboard/skills/page.js — Next.js / local skill library and browser integration.
"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import Card from "@/shared/components/Card";
import Input from "@/shared/components/Input";
import Modal, { ConfirmModal } from "@/shared/components/Modal";
import { getPreferredLocale } from "@/i18n/preference";
import { onLocaleChange } from "@/i18n/runtime";
import { BROWSER_MCP, BROWSER_SKILL, MAX_SKILLS } from "@/shared/utils/skillLibrary.js";
import { CopyButton } from "../agent-profiles/Instructions";
import AutoSkillCard from "./AutoSkillCard";
import SkillComposer from "./SkillComposer";
import { errorMessage, library, loadItem, upload } from "./library";

function download(item) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([item.text], { type: "text/plain;charset=utf-8" }));
  link.download = item.filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function BrowserCard({ t, preview }) {
  const [version, setVersion] = useState(undefined);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    library("/browser", { signal: controller.signal }).then(data => setVersion(data.version))
      .catch(err => { if (!controller.signal.aborted) setError(err); });
    return () => controller.abort();
  }, []);

  async function test() {
    setStatus("running");
    setError(null);
    try {
      await library("/browser", { method: "POST" });
      setStatus("ok");
    } catch (err) { setError(err); setStatus(""); }
  }
  return (
    <Card className="space-y-4" padding="sm">
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
          <span aria-hidden="true" className="material-symbols-outlined text-[26px]">language</span>
        </div>
        <div className="min-w-0 flex-1 basis-52">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">agent-browser</h2>
            {version && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">v{version}</span>}
          </div>
          <p className="mt-1 text-sm text-text-muted">{t("Control a separate browser with Vela CLI or MCP.", "Điều khiển trình duyệt riêng qua Vela CLI hoặc MCP.")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => preview(BROWSER_SKILL)}>{t("Guide", "Hướng dẫn")}</Button>
          <Button size="sm" variant="secondary" onClick={() => preview(BROWSER_MCP)}>{t("MCP config", "Cấu hình MCP")}</Button>
          <Button size="sm" icon="play_arrow" loading={status === "running"} disabled={!version} onClick={test}>{t("Test browser", "Kiểm tra trình duyệt")}</Button>
        </div>
      </div>
      <div className="lg-inset flex items-center gap-2 rounded-xl px-3 py-1.5">
        <span aria-hidden="true" className="material-symbols-outlined text-[17px] text-text-muted">terminal</span>
        <code className="flex-1 select-all text-xs">{version === null ? "npm i -g agent-browser@0.45.1" : "vela browser mcp"}</code>
        <CopyButton t={t} label={t("Copy command", "Sao chép lệnh")} value={version === null ? "npm i -g agent-browser@0.45.1" : "vela browser mcp"} />
      </div>
      {version === null && <p className="text-sm text-warning">{t("Install agent-browser, then reload this page.", "Cài agent-browser rồi tải lại trang này.")}</p>}
      {status === "ok" && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{t("Passed: opened a local test page, found and clicked the button, then closed the session.", "Đã mở trang mẫu, tìm và bấm nút thành công, sau đó đóng phiên.")}</p>}
      {error && <p role="alert" className="text-sm text-danger">{errorMessage(error, t)}</p>}
    </Card>
  );
}

export default function SkillsPage() {
  const locale = useSyncExternalStore(onLocaleChange, getPreferredLocale, () => "vi");
  const t = (en, vi) => locale === "vi" ? vi : en;
  const input = useRef(null);
  const [items, setItems] = useState(null);
  const [enableUpload, setEnableUpload] = useState(false);
  const [panel, setPanel] = useState("library");
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState(null);
  const [remove, setRemove] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState("");
  const [revision, setRevision] = useState(0);
  const [drag, setDrag] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    library("", { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setItems(data.items);
    }).catch(err => { if (!controller.signal.aborted) setError(err); });
    return () => controller.abort();
  }, [revision]);

  async function act(action, fn) {
    if (busy) return;
    setError(null);
    setNotice("");
    setBusy(action);
    try {
      const result = await fn();
      if (action !== "view") {
        setRevision(n => n + 1);
        setQuery("");
        setNotice(action === "upload" ? result : action);
        if (action === "upload") setEnableUpload(false);
      }
    } catch (err) { setError(err); }
    finally { setBusy(""); setRemove(null); }
  }

  function add(files) {
    if (files.length) act("upload", () => upload(files, enableUpload));
  }
  const visible = (items || []).filter(entry => `${entry.name} ${entry.filename} ${entry.kind}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div data-i18n-skip="true" className="mx-auto max-w-5xl space-y-5 text-text-main">
      <nav className="v-switch" aria-label="Công cụ kỹ năng">
        {[["library", "Thư viện"], ["compose", "Tạo với AI"], ["auto", "Auto Skill"], ["browser", "Trình duyệt"]].map(([id, label]) => (
          <button key={id} type="button" aria-pressed={panel === id} aria-controls={`skills-${id}`} onClick={() => setPanel(id)}>{label}</button>
        ))}
      </nav>
      <section id="skills-library" hidden={panel !== "library"}>
      <Card className="space-y-4" padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">{t("My library", "Kỹ năng đã lưu")} <span className="ms-1 text-xs font-normal text-text-muted">{items && `${items.length} / ${MAX_SKILLS}`}</span></h2>
          <Link href="/dashboard/agent-profiles" className="text-sm font-medium text-primary hover:underline">{t("Hồ sơ trợ lý", "Hồ sơ trợ lý")} →</Link>
        </div>
        <div className={`flex flex-wrap items-center gap-2 rounded-xl border border-dashed px-3 py-2 ${drag ? "border-primary bg-primary/10" : "border-primary/40 bg-primary/5"}`}
          onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={e => { e.preventDefault(); setDrag(false); if (items) add(Array.from(e.dataTransfer.files)); }}>
          <div className="min-w-0 flex-1 basis-56">
            <p className="text-sm font-semibold">{t("Drop skills or MCP configs here", "Thả tệp kỹ năng hoặc MCP tại đây")}</p>
            <p className="mt-1 text-xs leading-relaxed text-text-muted">.md · .markdown · .json · {t("Up to 20 files, 1 MiB per upload", "Tối đa 20 tệp, tổng 1 MiB")}</p>
          </div>
          <input hidden ref={input} type="file" multiple accept=".md,.markdown,.json" aria-label={t("Choose files", "Chọn tệp")}
            onChange={event => { add(Array.from(event.target.files)); event.target.value = ""; }} />
          <Button icon="upload_file" disabled={!!busy || !items} loading={busy === "upload"} onClick={() => input.current.click()}>{t("Upload", "Tải lên")}</Button>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 shrink-0 accent-primary" disabled={!!busy} checked={enableUpload} onChange={event => setEnableUpload(event.target.checked)} />
          <span>{t("Enable Auto Skill for the next Markdown upload", "Bật Auto Skill cho lần tải Markdown tiếp theo")}
            <small className="block text-text-muted">{t("Matching files, including previous selections, can be sent in full to the provider.", "Vela có thể gửi toàn văn tệp phù hợp cho nhà cung cấp, kể cả các kỹ năng đã chọn trước đây.")}</small>
          </span>
        </label>
        <p className="text-xs leading-relaxed text-text-muted">{t("Vela stores uploads locally. Only enable trusted Markdown without secrets. Uploading MCP configs does not run them.", "Chỉ bật kỹ năng tin cậy, không chứa bí mật. Tệp lưu trên máy, MCP không tự chạy.")}</p>
        {error && <div className="flex flex-wrap items-center gap-2"><p role="alert" className="text-sm text-danger">{errorMessage(error, t)}</p>
          <Button variant="secondary" size="sm" icon="refresh" disabled={!!busy} onClick={() => { setError(null); setRevision(n => n + 1); }}>{t("Refresh", "Tải lại")}</Button></div>}
        {notice && !error && <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
          <span className={notice === "partial" ? "text-warning" : "text-emerald-700 dark:text-emerald-300"}>{({
            saved: t("Saved to the library.", "Đã lưu vào thư viện."),
            enabled: t("Saved and enabled for matching requests.", "Đã lưu và bật cho yêu cầu phù hợp."),
            partial: t("Saved. Check the Auto Skill selection and file size.", "Đã lưu. Hãy kiểm tra lựa chọn và dung lượng tệp trong Auto Skill."),
            delete: t("Removed from your library.", "Đã xóa khỏi thư viện."),
          })[notice]}</span>
          {notice !== "delete" && <button type="button" className="font-medium text-primary underline" onClick={() => setPanel("auto")}>{t("Check Auto Skill", "Kiểm tra Auto Skill")}</button>}
        </div>}
        {items === null && !error && <p role="status" className="text-sm text-text-muted">{t("Loading…", "Đang tải…")}</p>}
        {items?.length === 0 && <p className="py-4 text-center text-sm text-text-muted">{t("Your library is empty. Create a skill above or upload a file.", "Chưa có kỹ năng. Chọn “Tạo với AI” hoặc tải tệp lên.")}</p>}
        {items?.length > 0 && <>
          <Input type="search" icon="search" aria-label={t("Search library", "Tìm trong thư viện")} placeholder={t("Search by name or type…", "Tìm theo tên hoặc loại…")} value={query} onChange={event => setQuery(event.target.value)} />
          {!visible.length && <p className="text-sm text-text-muted">{t("No matching files.", "Không tìm thấy tệp phù hợp.")}</p>}
          <ul className="divide-y divide-border">{visible.map(entry => (
            <li key={entry.id} className="flex items-center gap-2 py-2">
              <span className="w-12 shrink-0 rounded-lg bg-primary/10 py-1 text-center text-xs font-semibold text-primary">{entry.kind === "mcp" ? "MCP" : "Skill"}</span>
              <div className="min-w-0 flex-1"><h3 className="truncate text-sm font-semibold" title={entry.name}>{entry.name}</h3><p className="truncate text-xs text-text-muted">{entry.filename}</p></div>
              <Button variant="secondary" disabled={!!busy} onClick={() => act("view", async () => setPreview(await loadItem(entry.id)))}>{t("View", "Xem")}</Button>
              <Button variant="ghost" className="min-h-10 min-w-10 px-2" icon="delete" disabled={!!busy} aria-label={`${t("Delete", "Xóa")} ${entry.name}`} onClick={() => setRemove(entry)} />
            </li>
          ))}</ul>
        </>}
      </Card>
      </section>
      <section id="skills-compose" hidden={panel !== "compose"}>
        <SkillComposer t={t} busy={!!busy || !items} onSaving={saving => setBusy(saving ? "compose" : "")}
        onSaved={() => { setQuery(""); setNotice(""); setError(null); setRevision(n => n + 1); }} />
      </section>
      <section id="skills-auto" hidden={panel !== "auto"}>
        <AutoSkillCard key={revision} t={t} busy={!!busy} onSaving={saving => setBusy(saving ? "auto" : "")}
        onRefresh={() => setRevision(n => n + 1)} />
      </section>
      <section id="skills-browser" hidden={panel !== "browser"}>
        <BrowserCard t={t} preview={setPreview} />
      </section>
      {preview && <Modal isOpen onClose={() => setPreview(null)} title={preview.name} size="full"
        footer={<><CopyButton value={preview.text} t={t} label={t("Copy content", "Sao chép nội dung")} /><Button icon="download" onClick={() => download(preview)}>{t("Download", "Tải xuống")}</Button></>}>
        <p className="mb-3 text-sm text-text-muted">{preview.kind === "mcp" ? t("Review the command or URL, then merge this configuration in a compatible MCP client. Uploading does not connect it.", "Kiểm tra lệnh hoặc URL rồi thêm cấu hình vào ứng dụng hỗ trợ MCP. Tải lên không tự kết nối công cụ.") : t("Select this skill in Auto Skill for matching local requests.", "Chọn kỹ năng này trong Auto Skill để dùng cho yêu cầu phù hợp từ máy này.")}</p>
        <pre className="lg-inset max-h-[50vh] overflow-auto whitespace-pre-wrap break-words rounded-xl p-4 text-xs leading-relaxed" dir="auto">{preview.text}</pre>
      </Modal>}
      {remove && <ConfirmModal isOpen title={t("Remove from library?", "Xóa khỏi thư viện?")} message={<span className="break-words">{remove.name} · {t("Copies in profiles and clients will remain.", "Các bản sao trong hồ sơ và ứng dụng vẫn được giữ lại.")}</span>}
        loading={busy === "delete"} confirmText={t("Delete", "Xóa")} cancelText={t("Cancel", "Hủy")} onClose={() => { if (!busy) setRemove(null); }}
        onConfirm={() => act("delete", () => library(`?id=${encodeURIComponent(remove.id)}`, { method: "DELETE" }))} />}
    </div>
  );
}
