const unavailable = {
  ready: false, variant: "error", label: "Chưa xác định",
  message: "Không đọc được trạng thái OpenCode Infinite. Hãy kiểm tra lại.",
};

function retryTime({ cooldownUntil, cooldownRemainingMs }, now) {
  const valid = value => Number.isSafeInteger(value) && value > 0 && value <= 8_640_000_000_000_000;
  const relative = valid(cooldownRemainingMs) ? now + cooldownRemainingMs : 0;
  const deadline = valid(cooldownUntil) ? cooldownUntil : relative;
  // Keep the server's timestamp for display. Beyond one tick of clock skew,
  // schedule the recheck against the server's remaining duration instead.
  const skewed = deadline <= now || Math.abs(relative - deadline) >= 1000;
  const at = skewed && valid(relative) ? relative : deadline;
  if (!valid(at) || at <= now) return null;
  return {
    at,
    iso: new Date(deadline).toISOString(),
    // Do not advertise an earlier second than the actual deadline.
    local: new Date(Math.ceil(deadline / 1000) * 1000).toLocaleString("vi-VN", { timeZoneName: "short" }),
  };
}

// Only pass known UI values to the card. URLs, sidecar messages and action results can contain private data.
export function infiniteView(snapshot, now = Date.now()) {
  // The endpoint uses these exact messages instead of separate reason codes.
  const reason = snapshot?.status?.ok === false ? snapshot.status.message : null;
  if (reason === "OpenCode Infinite not configured") return {
    ready: false, variant: "neutral", label: "Chưa cấu hình",
    message: "Chưa cấu hình dịch vụ phụ trợ OpenCode Infinite.",
  };
  if (snapshot?.enabled === false) return {
    ready: false, variant: "neutral", label: "Đã tắt",
    message: "OpenCode Infinite đang tắt. OpenCode Free là dịch vụ riêng.",
  };
  if (snapshot?.enabled !== true) return unavailable;

  const { status, circuit } = snapshot;
  const online = snapshot.healthy === true && status?.ok === true;
  const blocked = status?.blocked === true;
  const offline = !online && !blocked && reason !== "OpenCode Infinite chưa sẵn sàng. Hãy kiểm tra lại sau.";
  const waiting = circuit?.open === true;
  const ready = online && snapshot.ready === true && circuit?.open === false && !status.recovering && !status.rotating && !blocked;
  const mode = status?.active || status?.mode;
  const activeMode = typeof mode === "string" ? mode.toUpperCase() : "";
  const details = {
    ready,
    canRotate: online && !blocked && !status.recovering && !status.rotating,
    activeMode: ["WARP", "TOR"].includes(activeMode) ? activeMode : "",
    limits: Number.isSafeInteger(circuit?.streak) && circuit.streak >= 0 && Number.isSafeInteger(circuit.threshold) && circuit.threshold > 0
      ? `${circuit.streak}/${circuit.threshold}` : null,
    burned: Number.isSafeInteger(status?.burned) && status.burned >= 0 ? status.burned : null,
    tor: ready && typeof status.routes?.tor === "boolean" ? status.routes.tor : null,
  };
  if (waiting) return {
    ...details, variant: offline ? "error" : "warning", label: offline ? "Ngoại tuyến" : "Đang chờ",
    message: offline ? "Dịch vụ phụ trợ ngoại tuyến và vẫn trong thời gian chờ." : "Tạm ngừng gửi yêu cầu do giới hạn sử dụng.",
    retry: retryTime(circuit, now),
  };
  if (offline) return {
    ...details, variant: "error", label: "Ngoại tuyến",
    message: "Không kết nối được với dịch vụ phụ trợ. Vela không tự chuyển sang gửi trực tiếp.",
  };
  if (blocked) return {
    ...details, variant: "warning", label: "Chưa sẵn sàng",
    message: "Dịch vụ phụ trợ đang khóa đường truyền (fail-closed) vì chưa có tuyến kết nối khả dụng.",
  };
  if (!ready) return {
    ...details, variant: "warning", label: "Chưa sẵn sàng",
    message: "Dịch vụ phụ trợ chưa sẵn sàng. Hãy kiểm tra lại sau.",
  };
  return {
    ...details, variant: "success", label: "Đã kết nối",
    message: "Dịch vụ phụ trợ đã phản hồi. Kiểm tra từng mô hình trong thẻ Mô hình.",
  };
}

export function watchRetry(at, onTick, refresh) {
  let timer;
  function tick() {
    const ms = at - Date.now();
    if (ms <= 0) return refresh();
    const seconds = Math.ceil(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    onTick(minutes ? `${minutes} phút ${seconds % 60} giây` : `${seconds} giây`);
    // Recompute from the deadline after delayed ticks (e.g. background tabs).
    timer = setTimeout(tick, ms % 1000 || 1000);
  }
  tick();
  return () => clearTimeout(timer);
}
