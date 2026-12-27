// dashboard/agent-profiles/page.js — Vela dashboard / Next.js client.
"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Button from "@/shared/components/Button";
import Card from "@/shared/components/Card";
import { CardSkeleton } from "@/shared/components/Loading";
import { ConfirmModal } from "@/shared/components/Modal";
import Toggle from "@/shared/components/Toggle";
import { onLocaleChange } from "@/i18n/runtime";
import { getPreferredLocale } from "@/i18n/preference";
import { useNotificationStore } from "@/store/notificationStore";
import { findConflicts, moveProfile, newProfile, prepareSave, profileSettings } from "./editor";
import { GlobalRules, ProfileEditor, ProfileList } from "./Profiles";
import TargetPicker from "./TargetPicker";

export default function AgentProfilesPage() {
  const locale = useSyncExternalStore(onLocaleChange, getPreferredLocale, () => "vi");
  const t = (en, vi) => locale === "vi" ? vi : en;
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [selected, setSelected] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState(null);
  const dirty = saved !== draft && JSON.stringify(saved) !== JSON.stringify(draft);

  useEffect(() => {
    const controller = new AbortController();
    profileSettings({ signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        setSaved(data);
        setDraft(data);
        setSelected(data.profiles.find(p => p.enabled)?.id ?? data.profiles[0]?.id ?? null);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = event => {
      event.preventDefault();
      event.returnValue = true;
    };
    const leavePage = event => {
      if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest?.("a[href]");
      if (!link || link.target || link.hasAttribute("download") || link.origin !== location.origin || link.pathname === location.pathname) return;
      const message = locale === "vi" ? "Rời trang và bỏ các thay đổi chưa lưu?" : "Leave this page and lose unsaved changes?";
      if (!window.confirm(message)) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    // Next's sidebar navigation is client-side and never fires beforeunload.
    document.addEventListener("click", leavePage, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", leavePage, true);
    };
  }, [dirty, locale]);

  if (failed) return (
    <Card className="space-y-3 text-center" data-i18n-skip="true">
      <p role="alert" className="text-danger">{t("Could not load agent profiles. No settings were changed.", "Không tải được hồ sơ tác nhân. Cài đặt chưa thay đổi.")}</p>
      <Button variant="secondary" icon="refresh" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>{t("Retry", "Thử lại")}</Button>
    </Card>
  );
  if (!draft) return (
    <div role="status" className="space-y-4" data-i18n-skip="true">
      <span className="sr-only">{t("Loading agent profiles…", "Đang tải hồ sơ tác nhân…")}</span>
      <CardSkeleton />
      <CardSkeleton />
    </div>
  );

  const { profiles, enabled } = draft;
  const index = profiles.findIndex(p => p.id === selected);
  const profile = profiles[index];
  const conflicts = findConflicts(profiles);
  const update = changes => {
    setError("");
    setDraft(current => ({ ...current, ...changes }));
  };
  const edit = changes => {
    setError("");
    setDraft(current => ({
      ...current,
      profiles: current.profiles.map(p => p.id === selected ? { ...p, ...changes } : p),
    }));
  };
  const add = () => {
    const created = newProfile();
    update({ profiles: [...profiles, created] });
    setSelected(created.id);
  };
  const confirm = () => {
    if (dialog === "delete") {
      update({ profiles: profiles.filter(p => p.id !== selected) });
      setSelected(profiles[index + 1]?.id ?? profiles[index - 1]?.id ?? null);
    } else {
      setDraft(saved);
      setError("");
      if (!saved.profiles.some(p => p.id === selected)) setSelected(null);
    }
    setDialog(null);
  };

  const save = async () => {
    const result = prepareSave(draft);
    if (result.error) {
      if (result.id !== undefined) setSelected(result.id);
      setError({
        name: t("Enter a profile name before saving.", "Nhập tên hồ sơ trước khi lưu."),
        length: t("Each prompt or rules field can hold up to 65,536 characters.", "Mỗi ô chỉ dẫn hoặc quy tắc chứa tối đa 65.536 ký tự."),
        size: t("Reduce the total size of agent profiles to 1 MiB or less.", "Giảm tổng dung lượng hồ sơ tác nhân xuống tối đa 1 MiB."),
      }[result.error]);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const data = await profileSettings({ agentProfiles: result.agentProfiles });
      setSaved(data);
      setDraft(data);
      useNotificationStore.getState().success(data.enabled
        ? t("Saved. Changes apply to the next chat request.", "Đã lưu. Thay đổi có hiệu lực từ yêu cầu trò chuyện tiếp theo.")
        : t("Saved. Using machine rules or the model default.", "Đã lưu. Dùng quy tắc từ máy hoặc mặc định của mô hình."));
    } catch (err) {
      setError(err.validation || t("Could not save. Your edits are still here. Try again.", "Không lưu được. Nội dung chỉnh sửa vẫn còn ở đây. Hãy thử lại."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-i18n-skip="true" className="space-y-4 text-text-main">
      <Card padding="sm" className="sticky top-0 z-10 bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 flex-1 basis-64 items-center gap-4">
            <Toggle checked={enabled} onChange={value => update({ enabled: value })} disabled={saving}
              title={t("Enable agent profiles", "Dùng hồ sơ trợ lý")} />
            <div>
              <h2 className="font-semibold">{t("Enable agent profiles", "Dùng hồ sơ trợ lý")}</h2>
              <p className="text-xs leading-relaxed text-text-muted sm:text-sm">
                {enabled
                  ? t("Profile first, then machine rules, then model defaults.", "Chọn hồ sơ, gán mô hình, nhập hướng dẫn rồi lưu.")
                  : t("Off for all chats. You can still edit and save rules.", "Đang tắt cho mọi cuộc trò chuyện. Bạn vẫn có thể sửa và lưu quy tắc.")}
              </p>
            </div>
          </div>
          <div className="ms-auto flex flex-wrap items-center justify-end gap-2">
            <span role="status" className="hidden text-xs font-medium text-warning sm:block">
              {dirty && !saving && t("Unsaved", "Chưa lưu")}
            </span>
            {dirty && (
              <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDialog("discard")}>{t("Discard", "Hủy sửa")}</Button>
            )}
            <Button icon="save" loading={saving} disabled={!dirty} onClick={save}>{t("Save changes", "Lưu thay đổi")}</Button>
          </div>
        </div>
        {profile && <p role="status" className="mt-2 text-sm text-text-muted">
          {!enabled ? "Đang tắt toàn bộ hồ sơ." : !profile.enabled ? "Hồ sơ này đang tắt." :
            !(profile.models.length || profile.aliases.length || profile.combos.length) ? "Chưa gán mô hình, bí danh hoặc nhóm." :
            !(profile.system.trim() || profile.rules.trim()) ? "Chưa có hướng dẫn để gửi." :
            conflicts.has(profile.id) ? "Có mục tiêu trùng. Vela ưu tiên hồ sơ đứng trước." :
            dirty ? "Lưu để áp dụng từ yêu cầu tiếp theo." : "Đã bật và có hướng dẫn cho mục tiêu đã chọn."}
        </p>}
        {error && <p role="alert" className="mt-2 break-words text-sm text-danger">{error}</p>}
      </Card>
      <fieldset disabled={saving} className="grid min-w-0 items-start gap-4 md:grid-cols-[minmax(13rem,0.4fr)_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)]">
        <legend className="sr-only">{t("Profile editor", "Trình chỉnh sửa hồ sơ")}</legend>
        <ProfileList t={t} profiles={profiles} selected={selected} onSelect={setSelected} onAdd={add} conflicts={conflicts} />
        {profile ? (
          <ProfileEditor t={t} key={profile.id} profile={profile} conflict={conflicts.get(selected)}
            index={index} count={profiles.length} edit={edit} onDelete={() => setDialog("delete")}
            onMove={offset => update({ profiles: moveProfile(profiles, selected, offset) })}
            onAddTargets={() => setDialog("targets")} />
        ) : (
          <GlobalRules t={t} value={draft.globalRules} onChange={globalRules => update({ globalRules })} />
        )}
      </fieldset>
      {dialog === "targets" && profile && <TargetPicker t={t} profile={profile} onChange={edit} onClose={() => setDialog(null)} />}
      {dialog === "delete" && profile && (
        <ConfirmModal isOpen title={t("Delete profile?", "Xóa hồ sơ?")} onClose={() => setDialog(null)} onConfirm={confirm}
          confirmText={t("Delete", "Xóa")} cancelText={t("Cancel", "Hủy")}
          message={<span className="break-words">{t("Remove", "Xóa")} <strong>{profile.name || t("Untitled profile", "Hồ sơ chưa đặt tên")}</strong>? {t("Save changes to confirm removal. Models, aliases and combos will not be deleted.", "Lưu thay đổi để xác nhận. Các mô hình, bí danh và combo sẽ không bị xóa.")}</span>} />
      )}
      {dialog === "discard" && (
        <ConfirmModal isOpen title={t("Discard changes?", "Hủy thay đổi?")} onClose={() => setDialog(null)} onConfirm={confirm}
          confirmText={t("Discard", "Hủy sửa")} cancelText={t("Keep editing", "Tiếp tục sửa")}
          message={t("Restore the last saved rules and profiles. Aliases created separately will remain.", "Khôi phục quy tắc và hồ sơ đã lưu gần nhất. Các bí danh được tạo riêng sẽ được giữ lại.")} />
      )}
    </div>
  );
}
