"use client";

import { useState, useEffect, useRef } from "react";
import { Card, Button } from "@/shared/components";
import { CONSOLE_LOG_CONFIG } from "@/shared/constants/config";

const GREEN = "text-[#4ade80]";
const YELLOW = "text-[#fbbf24]";
const RED = "text-[#fb7185]";
const MAGENTA = "text-[#dfa9cc]";
const MUTED = "text-[#9a8ca3]";

const LEVEL_COLORS = {
  log: GREEN,
  info: GREEN,
  warn: YELLOW,
  error: RED,
  debug: MAGENTA,
};

const CONTEXT_COLOR = "text-[#b69cf0]";

// "[12:34:56] " | symbols before the tag | "[CONTEXT]" | message
const LINE_RE = /^(\[\d{1,2}:\d{2}:\d{2}\]\s*)?(?:([^\w[\]]*)(\[[A-Za-z][^\]\n]*\]))?([\s\S]*)$/;

const LOG_TRANSLATIONS = [
  ["skipped: no eligible plain-text tool output", "bỏ qua: không có kết quả tool dạng văn bản phù hợp"],
  ["skipped: request failed:", "bỏ qua: gọi thất bại:"],
  ["skipped: disabled", "bỏ qua: đang tắt"],
  ["skipped:", "bỏ qua:"],
  ["No console logs yet.", "Chưa có nhật ký nào."],
  ["Driver:", "Trình điều khiển:"],
  ["Proxy required but failed", "Bắt buộc dùng proxy nhưng kết nối thất bại"],
  ["PROXY ROUTING VERIFIED", "ĐÃ XÁC MINH ĐỊNH TUYẾN PROXY"],
  ["RULES:PROFILE", "QUY_TẮC:HỒ_SƠ_VELA"],
  ["RULES:MACHINE", "QUY_TẮC:TỪ_MÁY"],
  ["RULES:DEFAULT", "QUY_TẮC:MẶC_ĐỊNH"],
  ["circuit opened for cooldown after", "đã ngắt mạch tạm nghỉ sau"],
  ["consecutive limited exits", "IP xoay liên tiếp bị giới hạn"],
  ["dropped cached session before rotate", "đã xóa session cũ trước khi xoay IP"],
  ["dropped cached session, next request re-mints", "đã xóa session cũ, lượt sau sẽ cấp mới"],
  ["OpenCode free lane overloaded, retry", "luồng OpenCode miễn phí quá tải, thử lại"],
  ["rotating exit IP", "đang xoay IP thoát"],
  ["rate limit exceeded", "vượt giới hạn tốc độ"],
  ["Free usage limit reached", "đã chạm giới hạn dùng miễn phí"],
  ["reset after", "mở lại sau"],
  ["request failed", "yêu cầu thất bại"],
  ["Connection refused", "từ chối kết nối"],
  ["timed out", "hết thời gian chờ"],
  ["Failed to fetch", "không thể kết nối tới máy chủ"],
  ["Server listening on", "Máy chủ đang chạy tại"],
  ["STREAM", "LUỒNG"],
  ["non-stream", "không luồng"],
  ["status=", "trạng_thái="],
  ["conn=", "tài_khoản="],
  ["pool=", "cụm_proxy="],
  ["attempt", "lần"],
  ["error:", "lỗi:"],
  ["ERROR", "LỖI"],
  ["WARN", "CẢNH BÁO"],
];

function translateMessage(text) {
  let out = text;
  for (const [src, dst] of LOG_TRANSLATIONS) {
    if (out.includes(src)) out = out.replaceAll(src, dst);
  }
  return out;
}

function renderEntry({ line, level }, viMode) {
  const match = line.match(LINE_RE) || [line, "", "", "", line];
  const [, time, symbol, context, message] = match;
  const displayMsg = viMode ? translateMessage(message) : message;
  return (
    <span className={LEVEL_COLORS[level] || LEVEL_COLORS.log}>
      {time && <span className={MUTED}>{time}</span>}
      {symbol}
      {context && <span className={CONTEXT_COLOR}>{context}</span>}
      {displayMsg}
    </span>
  );
}

export default function ConsoleLogClient() {
  const [logs, setLogs] = useState([]);
  const [connected, setConnected] = useState(false);
  const [viMode, setViMode] = useState(true);
  const logRef = useRef(null);

  const handleClear = async () => {
    try {
      await fetch("/api/translator/console-logs", { method: "DELETE" });
      // Giao diện sẽ tự xóa qua sự kiện SSE "clear"
    } catch (err) {
      console.error("Không thể xóa nhật ký console:", err);
    }
  };

  useEffect(() => {
    const es = new EventSource("/api/translator/console-logs/stream");

    es.onopen = () => setConnected(true);

    es.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === "init") {
        setLogs(msg.logs.slice(-CONSOLE_LOG_CONFIG.maxLines));
      } else if (msg.type === "line") {
        setLogs((prev) => {
          const next = [...prev, msg.line];
          return next.length > CONSOLE_LOG_CONFIG.maxLines ? next.slice(-CONSOLE_LOG_CONFIG.maxLines) : next;
        });
      } else if (msg.type === "lines") {
        setLogs((prev) => {
          const next = [...prev, ...msg.lines];
          return next.length > CONSOLE_LOG_CONFIG.maxLines ? next.slice(-CONSOLE_LOG_CONFIG.maxLines) : next;
        });
      } else if (msg.type === "clear") {
        setLogs([]);
      }
    };

    es.onerror = () => setConnected(false);

    return () => es.close();
  }, []);

  // Tự cuộn xuống cuối khi có log mới
  useEffect(() => {
    if (!logRef.current) return;
    logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
          <div className="flex items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 font-medium text-text-main">
              <span
                className={`h-2 w-2 rounded-full ${
                  connected ? "bg-emerald-400 shadow-[0_0_8px_rgba(74,222,128,0.65)]" : "bg-rose-400"
                }`}
              />
              {connected ? "Đang kết nối" : "Mất kết nối"}
            </span>
            <span className="text-text-muted tabular-nums">
              {logs.length} dòng
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              icon="translate"
              onClick={() => setViMode((v) => !v)}
              title="Chuyển đổi hiển thị tiếng Việt / log gốc"
            >
              {viMode ? "Tiếng Việt" : "Log gốc"}
            </Button>
            <Button size="sm" variant="outline" icon="delete" onClick={handleClear}>
              Xóa log
            </Button>
          </div>
        </div>
        <div
          ref={logRef}
          role="log"
          aria-live="polite"
          className="h-[calc(100dvh-14.5rem)] min-h-[300px] overflow-y-auto rounded-b-[18px] bg-[#131016] p-4 font-mono text-xs leading-relaxed text-[#f4eef5] custom-scrollbar"
        >
          {logs.length === 0 ? (
            <span className={MUTED}>Chưa có nhật ký nào.</span>
          ) : (
            <div className="space-y-1">
              {logs.map((entry, i) => (
                <div key={i} className="break-words">{renderEntry(entry, viMode)}</div>
              ))}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
