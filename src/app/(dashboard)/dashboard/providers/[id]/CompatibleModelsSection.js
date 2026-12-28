"use client";

import { useState } from "react";
import PropTypes from "prop-types";
import { Button } from "@/shared/components";
import { getCompatibleModelList, testCompatibleModel } from "./compatibleModels";

function CompatibleModelRow({ modelId, fullModel, alias, copied, onCopy, onDeleteAlias, canTest, testingModel, setTestingModel }) {
  const [testResult, setTestResult] = useState(null);
  const isTesting = canTest && testingModel === fullModel;
  const handleTest = async () => {
    if (!canTest || testingModel) return;
    setTestingModel(fullModel);
    try {
      setTestResult(await testCompatibleModel(fullModel));
    } finally {
      setTestingModel(null);
    }
  };
  const testStatus = !isTesting && testResult ? (testResult.ok ? "ok" : "error") : null;
  const borderColor = testStatus === "ok"
    ? "border-green-500/40"
    : testStatus === "error"
    ? "border-red-500/40"
    : "border-border";

  const iconColor = testStatus === "ok"
    ? "#22c55e"
    : testStatus === "error"
    ? "#ef4444"
    : undefined;

  return (
    <div className={`flex items-center gap-3 p-3 rounded-lg border ${borderColor} hover:bg-sidebar/50`}>
      <span
        aria-hidden="true"
        className="material-symbols-outlined text-base text-text-muted"
        style={iconColor ? { color: iconColor } : undefined}
      >
        {testStatus === "ok" ? "check_circle" : testStatus === "error" ? "cancel" : "smart_toy"}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">{modelId}</p>
        {alias && <p className="text-xs text-text-muted break-all">Bí danh: {alias}</p>}
        <div className="flex items-center gap-1 mt-1">
          <code className="min-w-0 break-all text-xs text-text-muted font-mono bg-sidebar px-1.5 py-0.5 rounded">{fullModel}</code>
          <div className="relative group/btn">
            <button
              type="button"
              aria-label={`Sao chép ${fullModel}`}
              onClick={() => onCopy(fullModel, `model-${modelId}`)}
              className="p-0.5 hover:bg-sidebar rounded text-text-muted hover:text-primary"
            >
              <span className="material-symbols-outlined text-sm">
                {copied === `model-${modelId}` ? "check" : "content_copy"}
              </span>
            </button>
            <span className="pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 text-[10px] text-text-muted whitespace-nowrap opacity-0 group-hover/btn:opacity-100 transition-opacity">
              {copied === `model-${modelId}` ? "Đã chép" : "Sao chép"}
            </span>
          </div>
          {canTest && (
            <div className="relative group/btn">
              <button
                type="button"
                aria-label={`Kiểm tra ${fullModel}`}
                onClick={handleTest}
                disabled={!!testingModel}
                className="p-0.5 hover:bg-sidebar rounded text-text-muted hover:text-primary transition-colors disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-sm" style={isTesting ? { animation: "spin 1s linear infinite" } : undefined}>
                  {isTesting ? "progress_activity" : "science"}
                </span>
              </button>
              <span className="pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 text-[10px] text-text-muted whitespace-nowrap opacity-0 group-hover/btn:opacity-100 transition-opacity">
                {isTesting ? "Đang kiểm tra…" : "Kiểm tra"}
              </span>
            </div>
          )}
        </div>
        <p role="status" className={`break-words text-xs ${testStatus === "error" ? "text-red-500" : "text-text-muted"}`}>
          {isTesting ? "Đang kiểm tra…" : testStatus === "ok" ? "Kiểm tra thành công." : testResult?.error}
        </p>
      </div>
      <button
        type="button"
        onClick={onDeleteAlias}
        className="p-1 hover:bg-red-50 rounded text-red-500"
        aria-label={alias ? `Xóa bí danh ${alias}` : `Xóa mô hình ${fullModel}`}
        title={alias ? "Xóa bí danh" : "Xóa mô hình"}
      >
        <span className="material-symbols-outlined text-sm">delete</span>
      </button>
    </div>
  );
}

export default function CompatibleModelsSection({ providerStorageAlias, providerDisplayAlias, modelAliases, customModels, copied, onCopy, onDeleteAlias, onAddCustomModel, onDeleteCustomModel, connections, isAnthropic }) {
  const [newModel, setNewModel] = useState("");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [testingModel, setTestingModel] = useState(null);
  const { models: allModels, activeConnection, prefixConflict } = getCompatibleModelList({
    providerStorageAlias, providerDisplayAlias, customModels, modelAliases, connections,
  });

  const handleAdd = async () => {
    if (!newModel.trim() || adding) return;
    const modelId = newModel.trim();
    if (allModels.some((model) => model.id === modelId)) {
      alert("Mô hình này đã có trong danh sách.");
      return;
    }

    setAdding(true);
    try {
      await onAddCustomModel(modelId);
      setNewModel("");
    } catch (error) {
      console.log("Error adding model:", error);
    } finally {
      setAdding(false);
    }
  };

  const handleImport = async () => {
    if (importing || !activeConnection) return;

    setImporting(true);
    try {
      const res = await fetch(`/api/providers/${activeConnection.id}/models`);
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Không thể nhập mô hình.");
        return;
      }
      const models = data.models || [];
      if (models.length === 0) {
        alert("/models không trả về mô hình nào.");
        return;
      }
      let importedCount = 0;
      for (const model of models) {
        const modelId = model.id || model.name || model.model;
        if (!modelId) continue;
        if (allModels.some((entry) => entry.id === modelId)) continue;
        await onAddCustomModel(modelId);
        importedCount += 1;
      }
      if (importedCount === 0) {
        alert("Không có mô hình mới để thêm.");
      }
    } catch (error) {
      console.log("Error importing models:", error);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">
        Thêm mô hình tương thích {isAnthropic ? "Anthropic" : "OpenAI"} theo ID hoặc nhập từ /models.
      </p>

      <div className="flex items-end gap-2 flex-wrap">
        <div className="flex-1 min-w-[240px]">
          <label htmlFor="new-compatible-model-input" className="text-xs text-text-muted mb-1 block">ID mô hình</label>
          <input
            id="new-compatible-model-input"
            type="text"
            value={newModel}
            onChange={(e) => setNewModel(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            placeholder={isAnthropic ? "claude-3-opus-20240229" : "gpt-4o"}
            className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:border-primary"
          />
        </div>
        <Button size="sm" icon="add" onClick={handleAdd} disabled={!newModel.trim() || adding}>
          {adding ? "Đang thêm…" : "Thêm"}
        </Button>
        <Button size="sm" variant="secondary" icon="download" onClick={handleImport} disabled={!activeConnection || importing}>
          {importing ? "Đang nhập…" : "Nhập từ /models"}
        </Button>
      </div>

      {prefixConflict && (
        <p role="status" className="text-xs text-text-muted">
          Tiền tố không hợp lệ hoặc trùng với dịch vụ có sẵn. Vela dùng ID dịch vụ để sao chép và kiểm tra đúng mô hình.
        </p>
      )}

      {!activeConnection && (
        <p role="status" className="text-xs text-text-muted">
          {connections.length ? "Tất cả kết nối đang tắt. Hãy bật một kết nối để nhập hoặc kiểm tra mô hình."
            : "Chưa có kết nối. Hãy thêm một kết nối để nhập hoặc kiểm tra mô hình."}
        </p>
      )}

      {allModels.length > 0 && (
        <div className="flex flex-col gap-3">
          {allModels.map(({ id, alias, source, publicModel }) => (
            <CompatibleModelRow
              key={`${source}-${providerStorageAlias}-${activeConnection?.id}-${publicModel}`}
              modelId={id}
              fullModel={publicModel}
              alias={alias}
              copied={copied}
              onCopy={onCopy}
              onDeleteAlias={() => source === "custom" ? onDeleteCustomModel(id) : onDeleteAlias(alias)}
              canTest={!!activeConnection}
              testingModel={testingModel}
              setTestingModel={setTestingModel}
            />
          ))}
        </div>
      )}
    </div>
  );
}

CompatibleModelsSection.propTypes = {
  providerStorageAlias: PropTypes.string.isRequired,
  providerDisplayAlias: PropTypes.string.isRequired,
  modelAliases: PropTypes.object.isRequired,
  customModels: PropTypes.arrayOf(PropTypes.object),
  copied: PropTypes.string,
  onCopy: PropTypes.func.isRequired,
  onDeleteAlias: PropTypes.func.isRequired,
  onAddCustomModel: PropTypes.func.isRequired,
  onDeleteCustomModel: PropTypes.func.isRequired,
  connections: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string,
    isActive: PropTypes.bool,
  })).isRequired,
  isAnthropic: PropTypes.bool,
};
