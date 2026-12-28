// dashboard/agent-profiles/Profiles.js — responsive navigation and rule editors.
import Button from "@/shared/components/Button";
import Card from "@/shared/components/Card";
import Input from "@/shared/components/Input";
import Toggle from "@/shared/components/Toggle";
import { TARGET_ICONS, TARGET_KEYS, targetCount } from "./editor";
import Instructions, { CopyButton } from "./Instructions";

function Icon({ icon, className = "" }) {
  return <span aria-hidden="true" className={`material-symbols-outlined shrink-0 text-[18px] ${className}`}>{icon}</span>;
}

export function ProfileList({ t, profiles, selected, onSelect, onAdd, conflicts }) {
  const globalLabel = t("Global rules", "Ghi chú dùng lại");
  const labels = profiles.map(p => p.name.trim() || t("Untitled profile", "Hồ sơ chưa đặt tên"));
  const optionStyle = active => `flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-start text-sm font-medium transition-colors ${
    active ? "bg-primary/10 text-text-main ring-1 ring-inset ring-primary/25" : "hover:bg-surface-2"}`;
  return (
    <Card padding="xs" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="ps-1 text-sm font-semibold">{t("Profiles", "Hồ sơ")} <span className="text-text-muted">{profiles.length}</span></h2>
        <Button size="sm" icon="add" onClick={onAdd} disabled={profiles.length >= 100}>{t("New profile", "Hồ sơ mới")}</Button>
      </div>
      <select value={selected || ""} aria-label={t("Select profile", "Chọn hồ sơ")} className="w-full min-w-0 truncate px-3 py-2 md:hidden"
        onChange={event => onSelect(event.target.value || null)}>
        <option value="">{globalLabel}</option>
        {profiles.map((p, i) => <option key={p.id} value={p.id}>{i + 1}. {labels[i]}{p.enabled ? "" : t(" (off)", " (tắt)")}</option>)}
      </select>
      <nav aria-label={t("Profiles", "Hồ sơ")} className="hidden space-y-2 md:block">
        <button type="button" className={optionStyle(!selected)} aria-pressed={!selected} onClick={() => onSelect(null)}>
          <Icon icon="public" className={!selected ? "text-primary" : "text-text-muted"} />{globalLabel}
        </button>
        <div className="max-h-[55vh] space-y-1 overflow-y-auto border-t border-border pt-2 custom-scrollbar">
          {profiles.map((p, i) => (
            <button type="button" key={p.id} className={optionStyle(selected === p.id)} aria-pressed={selected === p.id} onClick={() => onSelect(p.id)}>
              <span className="w-5 shrink-0 text-center font-mono text-xs text-text-muted">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate" title={labels[i]}>{labels[i]}</span>
                <span className="block text-xs font-normal text-text-muted">
                  {p.enabled ? `${t("Targets", "Đối tượng")} · ${targetCount(p)}` : t("Disabled", "Đang tắt")}
                </span>
              </span>
              {conflicts.has(p.id) && <Icon icon="warning" className="text-warning" />}
            </button>
          ))}
          {profiles.length === 0 && (
            <div className="space-y-2 p-3 text-center text-sm leading-relaxed text-text-muted">
              <Icon icon="smart_toy" className="text-primary" />
              <p>{t("Create a profile for a model, an alias or a combo. You can assign more than one.", "Tạo hồ sơ cho một hay nhiều mô hình, bí danh hoặc combo.")}</p>
            </div>
          )}
        </div>
      </nav>
      {profiles.length >= 100 && <p className="text-xs text-warning">{t("100-profile limit reached.", "Đã đạt giới hạn 100 hồ sơ.")}</p>}
    </Card>
  );
}

export function GlobalRules({ t, value, onChange }) {
  const example = t(
    "# Working agreements\n\n- Reply in the user's language.\n- Explain assumptions before changing code.\n- List the checks you ran and any remaining risks.",
    "# Quy tắc làm việc\n\n- Trả lời bằng ngôn ngữ của người dùng.\n- Nêu rõ giả định trước khi sửa mã.\n- Liệt kê những gì đã kiểm tra và các rủi ro còn lại."
  );
  return (
    <Card padding="none" className="min-w-0 space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Icon icon="public" className="text-primary" />{t("Global rules", "Ghi chú dùng lại")}</h2>
          <p className="mt-1 text-sm leading-relaxed text-text-muted">{t("Saved for reuse only. Copy these rules into a profile to apply them.", "Chỉ lưu để dùng lại. Hãy sao chép quy tắc vào hồ sơ muốn áp dụng.")}</p>
        </div>
        {!value && <Button size="sm" variant="secondary" icon="auto_awesome" onClick={() => onChange(example)}>{t("Use example", "Dùng mẫu")}</Button>}
      </div>
      <Instructions t={t} label={t("Notes · not sent", "Ghi chú · không gửi cho AI")} markdown value={value} onChange={onChange} rows={10} placeholder={example} />
      <div className="lg-inset space-y-2 rounded-2xl p-4 text-sm leading-relaxed">
        <h3 className="flex items-center gap-2 font-semibold"><Icon icon="account_tree" />{t("How matching works", "Cách chọn hồ sơ")}</h3>
        <p className="text-text-muted">{t("Use one enabled, non-empty profile: alias or combo, then provider/model, then model ID. Without a match, use machine rules or the model default. Notes and presets are not sent. Ruler applies separately when enabled.", "Chỉ dùng một hồ sơ đang bật và có nội dung: ưu tiên bí danh hoặc combo, rồi nhà cung cấp/mô hình, cuối cùng là ID mô hình. Không khớp thì dùng quy tắc từ máy, nếu không có thì dùng mặc định của mô hình. Ghi chú và mẫu prompt không tự gửi. Ruler áp dụng riêng khi bật.")}</p>
        <p className="text-text-muted">{t("For two roles on one model, create separate aliases such as reviewer and writer. Assign each to its own profile and use the alias as the model in your client.", "Để dùng hai vai trò trên một mô hình, tạo hai bí danh như reviewer và writer. Gán từng bí danh vào một hồ sơ riêng và dùng bí danh làm tên mô hình trong ứng dụng của bạn.")}</p>

      </div>
    </Card>
  );
}

function Assignments({ t, profile, edit, conflict, onAddTargets }) {
  const labels = { models: t("Model ID", "ID mô hình"), aliases: t("Alias", "Bí danh"), combos: "Combo" };
  const count = targetCount(profile);
  return (
    <section className="space-y-3 border-y border-border py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("Targets", "Đối tượng")} <span className="text-text-muted">{count}</span></h3>
        <Button size="sm" variant="secondary" icon="add" onClick={onAddTargets}>{t("Add targets", "Thêm đối tượng")}</Button>
      </div>
      {!count && <p className="text-sm leading-relaxed text-text-muted">{t("Choose model IDs, aliases or combos. This profile will not run until it has a target.", "Chọn ID mô hình, bí danh hoặc combo. Hồ sơ chỉ áp dụng khi có đối tượng.")}</p>}
      {TARGET_KEYS.filter(key => profile[key].length).map(key => (
        <div key={key} className="flex flex-wrap items-center gap-1.5">
          <span className="me-1 inline-flex items-center gap-1.5 text-xs font-medium text-text-muted"><Icon icon={TARGET_ICONS[key]} />{labels[key]}</span>
          {profile[key].map(value => (
            <div key={value} className="lg-inset inline-flex min-w-0 max-w-full items-center rounded-xl ps-2.5">
              <code className={`min-w-0 break-all text-xs ${conflict?.has(value) ? "text-warning" : ""}`}>{value}</code>
              <CopyButton t={t} value={value} label={`${t("Copy", "Sao chép")} ${value}`} />
              <button type="button" className="lg-btn me-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-text-muted hover:bg-danger/10 hover:text-danger"
                aria-label={`${t("Remove", "Bỏ")} ${value}`} onClick={() => edit({ [key]: profile[key].filter(item => item !== value) })}>
                <Icon icon="close" />
              </button>
            </div>
          ))}
        </div>
      ))}
      {conflict && <p role="status" className="text-sm leading-relaxed text-warning">{t("Highlighted targets are assigned to several enabled profiles. Only the first matching profile runs. Move a profile up or down to set priority.", "Đối tượng được tô màu có nhiều hồ sơ đang bật. Chỉ hồ sơ khớp đầu tiên được áp dụng. Di chuyển hồ sơ lên hoặc xuống để đặt ưu tiên.")}</p>}
    </section>
  );
}

export function ProfileEditor({ t, profile, conflict, index, count, edit, onMove, onDelete, onAddTargets }) {
  return (
    <Card padding="none" className="min-w-0 space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Icon icon="smart_toy" className="text-primary" />{t("Profile", "Hồ sơ")} {index + 1}</h2>
        <Toggle label={t("Enabled", "Bật hồ sơ này")} checked={profile.enabled} onChange={enabled => edit({ enabled })} />
      </div>
      <Input label={t("Profile name", "Tên hồ sơ")} value={profile.name} maxLength={128} required autoComplete="off"
        placeholder={t("e.g. Code reviewer", "Ví dụ: Người rà soát mã")} onChange={event => edit({ name: event.target.value })} />
      <Assignments t={t} profile={profile} edit={edit} conflict={conflict} onAddTargets={onAddTargets} />
      <Instructions t={t} label={t("System prompt", "Chỉ dẫn hệ thống")} value={profile.system} rows={3}
        placeholder={t("You are a code reviewer. Prioritize correctness and concise, actionable feedback.", "Bạn là người rà soát mã. Ưu tiên tính chính xác và đưa ra góp ý cụ thể, ngắn gọn.")}
        onChange={system => edit({ system })} />
      <Instructions t={t} label="AGENTS.md" markdown value={profile.rules} rows={7}
        placeholder={t("# Review checklist\n\n- Cite the file and line for each issue.\n- Suggest a test for every fix.", "# Danh sách rà soát\n\n- Ghi rõ tệp và dòng cho từng vấn đề.\n- Đề xuất kiểm thử cho mỗi thay đổi.")}
        onChange={rules => edit({ rules })} />
      {!(profile.system.trim() || profile.rules.trim()) && <p className="text-xs text-text-muted">{t("Add a system prompt, Markdown rules or both. Empty profiles are skipped.", "Thêm chỉ dẫn hệ thống, quy tắc Markdown hoặc cả hai. Hồ sơ trống sẽ được bỏ qua.")}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-1">
          <span className="me-1 text-xs text-text-muted">{t("Priority", "Ưu tiên")} {index + 1} / {count}</span>
          <Button icon="arrow_upward" variant="secondary" size="sm" disabled={!index} onClick={() => onMove(-1)}
            title={t("Move up", "Di chuyển lên")} aria-label={t("Move up", "Di chuyển lên")} />
          <Button icon="arrow_downward" variant="secondary" size="sm" disabled={index === count - 1} onClick={() => onMove(1)}
            title={t("Move down", "Di chuyển xuống")} aria-label={t("Move down", "Di chuyển xuống")} />
        </div>
        <Button icon="delete" variant="ghost" className="text-danger hover:text-danger" size="sm" onClick={onDelete}>{t("Delete profile", "Xóa hồ sơ")}</Button>
      </div>
    </Card>
  );
}
