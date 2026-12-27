// dashboard/agent-profiles/TargetPicker.js — client-side assignment picker.
import { useEffect, useId, useState } from "react";
import Button from "@/shared/components/Button";
import Input from "@/shared/components/Input";
import Modal from "@/shared/components/Modal";
import { useNotificationStore } from "@/store/notificationStore";
import { createAlias, readCatalog } from "./catalog";
import { TARGET_KEYS, TARGET_LIMIT } from "./editor";

function AliasForm({ t, models, initialModel, onCreated, onCancel, busy, setBusy }) {
  const [alias, setAlias] = useState("");
  const [model, setModel] = useState(initialModel);
  const [error, setError] = useState(null);
  const listId = useId();
  const errors = {
    name: t("Use letters, digits, dots, hyphens or underscores.", "Dùng chữ, số, dấu chấm, gạch ngang hoặc gạch dưới."),
    model: t("Enter a full provider/model ID.", "Nhập đầy đủ ID dạng nhà-cung-cấp/mô-hình."),
    taken: t("That name already belongs to an alias or combo. Choose another name.", "Tên này đã có bí danh hoặc combo sử dụng. Hãy chọn tên khác."),
    save: t("Could not create the alias. Check the list and retry.", "Không tạo được bí danh. Kiểm tra danh sách rồi thử lại."),
  };

  const submit = async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const problem = await createAlias(alias.trim(), model.trim());
      if (problem) return setError(problem);
      onCreated({ value: alias.trim(), detail: model.trim() });
      useNotificationStore.getState().success(t("Alias created. Save changes to apply the profile.", "Đã tạo bí danh. Lưu thay đổi để áp dụng hồ sơ."));
    } catch {
      setError("save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-text-muted">{t("Give one model multiple roles. For example, point reviewer and writer at the same model, then assign each alias to a different profile.", "Dùng một mô hình cho nhiều vai trò. Ví dụ: trỏ reviewer và writer đến cùng một mô hình rồi gán mỗi bí danh cho một hồ sơ.")}</p>
      <Input label={t("New alias", "Bí danh mới")} value={alias} maxLength={512} disabled={busy} required autoComplete="off"
        onChange={event => { setAlias(event.target.value); setError(null); }} placeholder="reviewer" />
      <Input label={t("Model ID", "ID mô hình")} value={model} list={listId} maxLength={512} disabled={busy} required autoComplete="off"
        hint={t("Search available models or type provider/model.", "Tìm mô hình có sẵn hoặc nhập nhà-cung-cấp/mô-hình.")}
        onChange={event => { setModel(event.target.value); setError(null); }} placeholder="cx/gpt-5.4" />
      <datalist id={listId}>{models.map(row => <option key={row.value} value={row.value} />)}</datalist>
      <p className="text-xs leading-relaxed text-text-muted">{t("Creating an alias saves it immediately in Vela, even if you later discard the profile.", "Bí danh sẽ được lưu ngay trong Vela, kể cả khi bạn hủy thay đổi của hồ sơ.")}</p>
      {error && <p role="alert" className="text-sm text-danger">{errors[error]}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={onCancel}>{t("Cancel", "Hủy")}</Button>
        <Button type="submit" loading={busy} icon="add">{t("Create & assign", "Tạo và gán")}</Button>
      </div>
    </form>
  );
}

const EMPTY_CATALOG = { models: [], aliases: [], combos: [] };

export default function TargetPicker({ t, profile, onChange, onClose }) {
  const [kind, setKind] = useState("models");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [catalog, setCatalog] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(50);
  const labels = { models: t("Model IDs", "ID mô hình"), aliases: t("Aliases", "Bí danh"), combos: "Combos" };
  const hints = {
    models: t("Search or enter a model ID", "Tìm hoặc nhập ID mô hình"),
    aliases: t("Search or enter an existing alias", "Tìm hoặc nhập bí danh đã có"),
    combos: t("Search or enter a combo name", "Tìm hoặc nhập tên combo"),
  };
  const selected = profile[kind];
  const available = (catalog || EMPTY_CATALOG)[kind];
  const known = new Set(available.map(row => row.value));
  const manual = selected.filter(value => !known.has(value)).map(value => ({
    value,
    detail: t("Entered manually · Not in the current list", "Nhập thủ công · Không có trong danh sách hiện tại"),
  }));
  const rows = [...manual, ...available];
  const term = query.trim().toLowerCase();
  const filtered = rows.filter(row => !term || `${row.value} ${row.detail || ""}`.toLowerCase().includes(term));
  const full = selected.length >= TARGET_LIMIT;

  useEffect(() => {
    const controller = new AbortController();
    readCatalog(controller.signal)
      .then(data => { if (!controller.signal.aborted) setCatalog(data); })
      .catch(() => { if (!controller.signal.aborted) setCatalog({ ...EMPTY_CATALOG, partial: true }); });
    return () => controller.abort();
  }, [refresh]);

  const changeKind = key => {
    setKind(key);
    setQuery("");
    setError("");
    setLimit(50);
  };

  const add = values => {
    const merged = [...new Set([...selected, ...values])];
    if (merged.length > TARGET_LIMIT) return setError(t("Choose up to 100 entries per type.", "Chọn tối đa 100 mục cho mỗi loại."));
    if (!values.length || values.some(v => !v || v.length > 512 || (kind !== "models" && v.includes("/")))) {
      return setError(t("Use exact IDs up to 512 characters. Only model IDs can contain /.", "Nhập ID chính xác, tối đa 512 ký tự. Chỉ ID mô hình mới được chứa dấu gạch chéo."));
    }
    if (merged.length === selected.length) return setError(t("Already assigned to this profile.", "Đã gán cho hồ sơ này."));
    setError("");
    onChange({ [kind]: merged });
    return true;
  };

  const submit = event => {
    event.preventDefault();
    const values = query.split(/[,\n]/).map(value => value.trim()).filter(Boolean);
    if (add(values)) setQuery("");
  };

  return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} closeOnOverlay={!creating}
      title={creating ? t("New alias", "Bí danh mới") : t("Add targets", "Thêm đối tượng")} size="xl">
      {creating ? (
        <AliasForm t={t} models={catalog?.models || []} busy={busy} setBusy={setBusy}
          initialModel={profile.models.find(id => id.includes("/")) || ""}
          onCancel={() => setCreating(false)}
          onCreated={row => {
            setCatalog(current => ({ ...current, aliases: [row, ...current.aliases] }));
            setCreating(false);
            setQuery("");
            setError("");
            if (!selected.includes(row.value)) add([row.value]);
          }} />
      ) : (
        <div className="space-y-3">
          <div role="group" aria-label={t("Target type", "Loại đối tượng")} className="lg-inset grid grid-cols-3 rounded-2xl p-1">
            {TARGET_KEYS.map(key => (
              <button key={key} type="button" onClick={() => changeKind(key)} aria-pressed={kind === key}
                className={`lg-btn min-h-10 rounded-xl px-1 text-xs font-semibold sm:text-sm ${kind === key ? "lg-segment-active bg-surface text-text-main" : "text-text-muted hover:text-text-main"}`}>
                {labels[key]}{profile[key].length > 0 && ` (${profile[key].length})`}
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="flex items-center gap-2">
            <Input icon="search" className="min-w-0 flex-1" value={query} aria-label={hints[kind]} autoComplete="off"
              placeholder={hints[kind]} onChange={event => { setQuery(event.target.value); setError(""); setLimit(50); }} />
            <Button type="submit" variant="secondary" disabled={!term || full}>{t("Add", "Thêm")}</Button>
          </form>
          <p className="text-xs leading-relaxed text-text-muted">
            {t("Select several or enter exact, case-sensitive names separated by commas. Press Enter to add.", "Chọn nhiều mục hoặc nhập tên chính xác, phân biệt hoa thường và cách nhau bằng dấu phẩy. Nhấn Enter để thêm.")}
          </p>
          {kind === "aliases" && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 flex-1 text-xs text-text-muted">{t("Use separate aliases for different roles on one model.", "Dùng nhiều bí danh cho các vai trò khác nhau trên cùng mô hình.")}</span>
              <Button size="sm" icon="add" variant="secondary" disabled={!catalog || full} onClick={() => setCreating(true)}>{t("New alias", "Bí danh mới")}</Button>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          {catalog?.partial && <p role="status" className="text-xs text-warning">{t("Some lists are unavailable. Refresh or add names manually.", "Không tải được một số danh sách. Hãy làm mới hoặc nhập tên thủ công.")}</p>}
          <div className="max-h-64 overflow-y-auto overscroll-contain rounded-xl border border-border custom-scrollbar">
            {!catalog || !filtered.length ? (
              <p className="px-3 py-5 text-center text-sm text-text-muted" role="status">
                {!catalog ? t("Loading targets…", "Đang tải…") : t("No matches. You can still add an exact name above.", "Không có kết quả. Bạn vẫn có thể nhập tên chính xác ở trên.")}
              </p>
            ) : filtered.slice(0, limit).map(({ value, detail }) => {
              const checked = selected.includes(value);
              return (
                <label key={value} className={`flex cursor-pointer items-center gap-3 border-b border-border-subtle px-3 py-2.5 last:border-b-0 hover:bg-surface-2 ${checked ? "bg-primary/10" : ""}`}>
                  <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={checked} disabled={full && !checked}
                    onChange={() => {
                      if (!checked) return add([value]);
                      setError("");
                      onChange({ [kind]: selected.filter(item => item !== value) });
                    }} />
                  <span className="min-w-0">
                    <code className="block break-all text-sm">{value}</code>
                    {detail && <span className="block truncate text-xs text-text-muted" title={detail}>{detail}</span>}
                  </span>
                </label>
              );
            })}
            {filtered.length > limit && <Button variant="ghost" fullWidth onClick={() => setLimit(count => count + 50)}>{t("Show more", "Xem thêm")}</Button>}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 text-xs text-text-muted" role="status">
              <Button variant="ghost" size="sm" icon="refresh" aria-label={t("Refresh lists", "Làm mới danh sách")} disabled={!catalog}
                onClick={() => { setCatalog(null); setRefresh(count => count + 1); }} />
              {t("Selected", "Đã chọn")} {selected.length} / {TARGET_LIMIT}
            </div>
            <Button icon="check" onClick={onClose}>{t("Done", "Xong")}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
