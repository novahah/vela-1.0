// dashboard/skills/SkillPicker.js — preview and append a copy to an unsaved profile.
import { useEffect, useState } from "react";
import Button from "@/shared/components/Button";
import Modal from "@/shared/components/Modal";
import { BROWSER_SKILL, appendSkill } from "@/shared/utils/skillLibrary.js";
import { errorMessage, library, loadItem } from "./library";

export default function SkillPicker({ t, value, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [item, setItem] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    library("", { signal: controller.signal }).then(({ items }) => {
      if (!controller.signal.aborted) setItems([BROWSER_SKILL, ...items.filter(i => i.kind === "skill")]);
    }).catch(err => { if (!controller.signal.aborted) setError(err); });
    return () => controller.abort();
  }, [open]);

  async function choose(id) {
    setError(null);
    setItem(null);
    if (!id) return;
    setLoading(true);
    try { setItem(await loadItem(id)); }
    catch (err) { setError(err); }
    finally { setLoading(false); }
  }

  function insert() {
    try { onChange(appendSkill(value, item)); setOpen(false); }
    catch (err) { setError(err); }
  }

  return (
    <>
      <Button size="sm" variant="ghost" icon="extension" className="px-2" disabled={disabled || loading}
        onClick={() => { setItems([]); setItem(null); setError(null); setOpen(true); }}>
        {t("Add skill", "Thêm skill")}
      </Button>
      {open && <Modal isOpen onClose={() => setOpen(false)} title={t("Add skill", "Thêm skill")} size="xl"
        footer={<Button icon="add" onClick={insert} disabled={!item || loading}>{t("Append to rules", "Thêm vào quy tắc")}</Button>}>
        <div className="space-y-3 text-sm" data-i18n-skip="true">
          <select className="w-full p-2" aria-label={t("Choose a skill", "Chọn skill")} disabled={loading || !items.length}
            defaultValue="" onChange={e => choose(e.target.value)}>
            <option value="">{t("Choose a skill", "Chọn skill")}</option>
            {items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          {item && <pre className="lg-inset max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl p-3 text-xs">{item.text}</pre>}
          <p className="text-text-muted">{t("Review before saving. A copy will be sent to your model with these rules. Tools must be connected separately.", "Xem kỹ trước khi lưu. Bản sao sẽ được gửi cho mô hình cùng các quy tắc này. Công cụ cần được kết nối riêng.")}</p>
          {error && <p role="alert" className="text-danger">{errorMessage(error, t)}</p>}
        </div>
      </Modal>}
    </>
  );
}
