"use client";
import { useState } from "react";
import { Button, Card } from "@/shared/components";
import { useNotificationStore } from "@/store/notificationStore";

const snippets = [
  ["cURL", 'curl -fsS "$VELA_BASE/v1/models" -H "Authorization: Bearer $VELA_API_KEY"'],
  ["HTTPie", 'http GET "$VELA_BASE/v1/models" "Authorization:Bearer $VELA_API_KEY"'],
  ["PowerShell", 'Invoke-RestMethod -Uri "$env:VELA_BASE/v1/models" -Headers @{Authorization="Bearer $env:VELA_API_KEY"}'],
  ["Aider", 'OPENAI_API_BASE="$VELA_BASE/v1" OPENAI_API_KEY="$VELA_API_KEY" aider --model "openai/$VELA_MODEL"'],
];

export default function QuickCommands() {
  const [index, setIndex] = useState(0);
  const [name, command] = snippets[index];
  async function copy() {
    const origin = window.location.origin;
    const prefix = name === "PowerShell" ? `$env:VELA_BASE = "${origin}"` : `VELA_BASE='${origin}'`;
    try {
      await navigator.clipboard.writeText(`${prefix}\n${command}`);
      useNotificationStore.getState().success("Đã sao chép lệnh kèm địa chỉ Vela.");
    } catch { useNotificationStore.getState().error("Không thể sao chép. Vui lòng chọn lệnh thủ công."); }
  }
  return <Card title="Lệnh kết nối nhanh" icon="terminal">
    <div className="v-settings-tabs" role="group" aria-label="Chọn công cụ">{snippets.map(([label], i) =>
      <button type="button" key={label} aria-pressed={i === index} onClick={() => setIndex(i)}>{label}</button>)}</div>
    <p className="text-sm text-text-muted mb-3">{name === "Aider" ? "Đặt VELA_MODEL thành tên đầy đủ, ví dụ nhà-cung-cấp/mô-hình. Aider có thể gửi nội dung dự án đến mô hình." : "Xem danh sách mô hình mà không gửi tin nhắn."} Đặt VELA_API_KEY trong môi trường của bạn. Nút sao chép sẽ thêm địa chỉ Vela hiện tại, không chứa khóa.</p>
    <pre className="lg-inset p-3 rounded-xl text-xs whitespace-pre-wrap break-all mb-3" data-i18n-skip="true">{command}</pre>
    <Button variant="secondary" icon="content_copy" onClick={copy}>Sao chép lệnh {name}</Button>
  </Card>;
}
