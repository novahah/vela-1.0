"use client";

import { useEffect, useState } from "react";
import Button from "@/shared/components/Button";
import Card from "@/shared/components/Card";
import Input from "@/shared/components/Input";
import Toggle from "@/shared/components/Toggle";
import { CopyButton } from "../agent-profiles/Instructions";
import { errorMessage, library } from "./library";

const mcpConfig = JSON.stringify({ mcpServers: { "vela-skills": { command: "vela", args: ["skills", "mcp"] } } }, null, 2);

function SkillDiscovery({ t }) {
  return (
    <details className="text-xs leading-relaxed text-text-muted">
      <summary className="cursor-pointer font-medium text-primary">{t("Let the model choose via MCP (optional)", "Để mô hình tự chọn qua MCP (tùy chọn)")}</summary>
      <p className="mt-2">{t(
        "Use Node.js 22.13+ and the same data directory as Vela. Add this stdio server to a trusted local MCP client and enable it. It runs vela skills mcp to list selected skills and read their full text for the model. Turning off Auto Skill stops new reads.",
        "Dùng Node.js 22.13+ và cùng thư mục dữ liệu với Vela. Thêm và bật máy chủ stdio này trong ứng dụng MCP tin cậy trên máy. Lệnh vela skills mcp cho phép ứng dụng liệt kê skill đã chọn và đọc toàn văn cho mô hình. Tắt Auto Skill để chặn lượt đọc mới."
      )}</p>
      <div className="lg-inset mt-2 flex items-start gap-2 rounded-xl p-3">
        <pre className="min-w-0 flex-1 overflow-x-auto select-all">{mcpConfig}</pre>
        <CopyButton t={t} label={t("Copy MCP config", "Sao chép cấu hình MCP")} value={mcpConfig} />
      </div>
    </details>
  );
}

export default function AutoSkillCard({ t, busy, onSaving, onRefresh }) {
  const [settings, setSettings] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState(null);
  const [text, setText] = useState("");
  const [names, setNames] = useState(null);
  const [skills, setSkills] = useState([]);
  const locked = busy || previewing;

  useEffect(() => {
    const controller = new AbortController();
    library("/auto", { signal: controller.signal }).then(({ enabled, skillIds, options }) => {
      if (controller.signal.aborted) return;
      setSettings({ enabled, skillIds });
      setSkills(options.sort((a, b) => a.name.localeCompare(b.name)));
    }).catch(err => { if (!controller.signal.aborted) setError(err); });
    return () => controller.abort();
  }, []);

  async function save(next) {
    onSaving(true);
    setError(null);
    setNames(null);
    try {
      setSettings(await library("/auto", { method: "PUT", body: JSON.stringify(next) }));
    } catch (err) {
      // A lost response doesn't tell us whether the server committed the change.
      setSettings(null);
      setError(err);
    } finally { onSaving(false); }
  }

  function choose(id, selected) {
    const { enabled, skillIds } = settings;
    save({ enabled, skillIds: selected ? [...skillIds, id] : skillIds.filter(value => value !== id) });
  }

  async function preview(event) {
    event.preventDefault();
    if (locked || !settings.enabled || !text.trim()) return;
    setPreviewing(true);
    setError(null);
    setNames(null);
    try {
      const result = await library("/auto", { method: "POST", body: JSON.stringify({ text }) });
      setNames(result.names);
    } catch (err) { setError(err); }
    finally { setPreviewing(false); }
  }

  return (
    <Card padding="sm" className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
          <span aria-hidden="true" className="material-symbols-outlined text-[26px]">auto_awesome</span>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Auto Skill</h2>
          <p className="mt-1 text-sm text-text-muted">{t("Vela matches your latest message locally, without a model call.", "Vela đối chiếu tin nhắn mới nhất ngay trên máy, không gọi mô hình.")}</p>
        </div>
        {settings && <Toggle title="Auto Skill" checked={settings.enabled} disabled={locked} onChange={enabled => save({ ...settings, enabled })} />}
      </div>
      <p className="text-sm leading-relaxed">{t(
        "When enabled for direct local chats, Auto Skill sends up to two matching files in full to your model provider. If nothing matches or selection fails, chat continues without them.",
        "Khi bật Auto Skill và trò chuyện trực tiếp từ máy này, Vela gửi toàn văn tối đa hai tệp phù hợp cho nhà cung cấp mô hình. Nếu không khớp hoặc gặp lỗi khi chọn, cuộc trò chuyện vẫn tiếp tục mà không kèm skill."
      )}</p>
      {!settings && !error && <p role="status" className="text-sm text-text-muted">{t("Loading…", "Đang tải…")}</p>}
      {settings && <>
        {skills.length > 0 && <fieldset className="min-w-0" disabled={locked}>
          <legend className="mb-2 text-xs font-medium text-text-muted">
            {t("Select only Markdown you trust", "Chỉ chọn Markdown bạn tin cậy")} · {settings.skillIds.length} / {skills.length} {t("selected", "đã chọn")} · {t("Saves automatically", "Tự động lưu")}
          </legend>
          <div className="grid max-h-52 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
            {skills.map(({ id, name, chars }) => {
              const selected = settings.skillIds.includes(id);
              return (
                <label key={id} className={`flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-sm ${selected ? "border-primary/30 bg-primary/5" : "border-border"} ${locked ? "cursor-wait" : "cursor-pointer"}`}>
                  <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={selected} onChange={event => choose(id, event.target.checked)} />
                  <span className="truncate" title={name}>{name}</span>
                  {chars > 16_384 && <span className="shrink-0 text-xs text-text-muted">{t("MCP only", "Chỉ MCP")}</span>}
                </label>
              );
            })}
          </div>
        </fieldset>}
        {skills.length === 0 && <p className="text-sm text-text-muted">{t("Create or upload a Markdown skill to get started. MCP configurations are excluded.", "Tạo hoặc tải skill Markdown lên để bắt đầu. Không áp dụng cho cấu hình MCP.")}</p>}
        {!settings.enabled ? <p className="text-sm text-text-muted">{t("Auto Skill is off. Your choices are saved.", "Auto Skill đang tắt. Các lựa chọn vẫn được lưu.")}</p>
          : skills.length > 0 && (settings.skillIds.length === 0 ? <p className="text-sm text-text-muted">{t("Select a skill to preview matches.", "Chọn skill để xem trước kết quả.")}</p> :
            <form onSubmit={preview} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Input className="min-w-0 flex-1 basis-56" aria-label={t("Sample request", "Yêu cầu mẫu")} autoComplete="off" maxLength={16384}
                  placeholder={t("Try: Review this pull request", "Thử: Rà soát thay đổi này")} disabled={locked} value={text}
                  onChange={event => { setText(event.target.value); setNames(null); setError(null); }} />
                <Button type="submit" icon="search" loading={previewing} disabled={locked || !text.trim()}>{t("Preview matches", "Xem trước kết quả")}</Button>
              </div>
              <p className="text-xs text-text-muted">{t("Preview stays local. Only names are shown.", "Xem trước ngay trên máy, chỉ hiển thị tên skill.")}</p>
              {names && <p role="status" className="break-words text-sm font-medium text-primary">{names.length ? `${t("Matches", "Skill phù hợp")}: ${names.join(", ")}` : t("No matching skills.", "Không có skill phù hợp.")}</p>}
            </form>)}
      </>}
      {error && <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-sm text-danger">{error.skillCode === "forbidden" ? errorMessage(error, t) : settings
          ? t("Preview failed. Please try again.", "Không thể xem trước. Hãy thử lại.")
          : t("Could not confirm Auto Skill settings. Refresh to check.", "Không thể xác nhận cài đặt Auto Skill. Hãy tải lại để kiểm tra.")}</p>
        {!settings && <Button size="sm" variant="secondary" icon="refresh" disabled={busy} onClick={onRefresh}>{t("Refresh", "Tải lại")}</Button>}
      </div>}
      <SkillDiscovery t={t} />
    </Card>
  );
}
