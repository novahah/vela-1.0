import { afterEach, describe, expect, it, vi } from "vitest";
import { infiniteView, watchRetry } from "@/app/(dashboard)/dashboard/providers/[id]/infiniteView.js";

const now = Date.parse("2026-01-01T10:20:30.000Z");
const online = {
  enabled: true, healthy: true, ready: true,
  circuit: { open: false, streak: 0, threshold: 6 },
  status: { ok: true, mode: "warp", burned: 0, routes: { tor: false } },
};
const waiting = {
  ...online, ready: false,
  circuit: { open: true, cooldownUntil: now + 1250, cooldownRemainingMs: 1250 },
};

describe("OpenCode Infinite dashboard status", () => {
  it("shows an explicit disabled state instead of an old cooldown", () => {
    const view = infiniteView({ ...waiting, enabled: false }, now);
    expect(view).toMatchObject({ ready: false, label: "Đã tắt" });
    expect(view.retry).toBeUndefined();
  });

  it("distinguishes missing setup, intentionally disabled, recovering and offline services", () => {
    const failure = (enabled, message) => infiniteView({
      enabled, ready: false, healthy: false, status: { ok: false, message }, circuit: { open: false },
    });
    expect(failure(false, "OpenCode Infinite disabled").label).toBe("Đã tắt");
    for (const enabled of [false, true]) {
      expect(failure(enabled, "OpenCode Infinite not configured")).toMatchObject({ ready: false, label: "Chưa cấu hình" });
    }
    expect(failure(true, "OpenCode Infinite chưa sẵn sàng. Hãy kiểm tra lại sau.").label).toBe("Chưa sẵn sàng");
    expect(infiniteView({
      enabled: true, ready: false, healthy: false, status: { ok: false, blocked: true }, circuit: { open: false },
    })).toMatchObject({ ready: false, label: "Chưa sẵn sàng", message: expect.stringContaining("fail-closed") });
    expect(failure(true, "Sidecar unreachable").label).toBe("Ngoại tuyến");
  });

  it("only unlocks for confirmed readiness and does not imply the model was tested", () => {
    expect(infiniteView(online)).toMatchObject({
      ready: true, label: "Đã kết nối", message: expect.stringContaining("Kiểm tra từng mô hình"),
      limits: "0/6", burned: 0, tor: false, activeMode: "WARP",
    });
    expect(infiniteView({ ...online, ready: false })).toMatchObject({ ready: false, label: "Chưa sẵn sàng" });
    for (const patch of [
      { ready: "true" }, { healthy: false }, { enabled: 1 }, { circuit: {} }, { status: null },
      { status: { ok: true, recovering: true } }, { status: { ok: true, rotating: true } },
      { circuit: waiting.circuit },
    ]) expect(infiniteView({ ...online, ...patch }, now).ready).toBe(false);
  });

  it("does not display untrusted addresses, sidecar text, malformed metrics or action results", () => {
    const privateText = "private-fixture";
    const data = {
      ...online, gateUrl: privateText, controlUrl: privateText, error: privateText,
      result: { ip: privateText, message: privateText },
      status: { ok: true, message: privateText, ip: privateText, proxy: privateText, active: privateText, burned: privateText, routes: { tor: privateText } },
      circuit: { open: false, streak: privateText, threshold: 6 },
    };
    for (const healthy of [true, false]) {
      const view = infiniteView({ ...data, healthy });
      expect(JSON.stringify(view)).not.toContain(privateText);
      expect(view).toMatchObject({ limits: null, burned: null, tor: null, activeMode: "" });
    }
    expect(infiniteView(null)).toMatchObject({ ready: false, label: "Chưa xác định" });
  });

  it("keeps a real cooldown visible even if the service also goes offline", () => {
    for (const healthy of [true, false]) {
      const view = infiniteView({ ...waiting, healthy }, now);
      expect(view).toMatchObject({
        ready: false, canRotate: healthy, label: healthy ? "Đang chờ" : "Ngoại tuyến",
        retry: { at: now + 1250, iso: "2026-01-01T10:20:31.250Z" },
      });
      expect(view.retry.local).toBe(new Date(now + 2000).toLocaleString("vi-VN", { timeZoneName: "short" }));
    }
  });

  it.each([-3600000, 3600000])("keeps the server deadline but counts down a full day with %i ms of client clock skew", skew => {
    const clientNow = now + skew;
    const circuit = { open: true, cooldownUntil: now + 86400000, cooldownRemainingMs: 86400000 };
    const { retry } = infiniteView({ ...waiting, circuit }, clientNow);
    expect(retry.at - clientNow).toBe(86400000);
    expect(retry.iso).toBe("2026-01-02T10:20:30.000Z");
    expect(retry.local).toBe(new Date(circuit.cooldownUntil).toLocaleString("vi-VN", { timeZoneName: "short" }));
  });

  it("allows normal response latency and rejects malformed relative durations", () => {
    for (const cooldownRemainingMs of [1250, -1, 0, null, "3000", 9e15]) {
      const circuit = { ...waiting.circuit, cooldownRemainingMs };
      expect(infiniteView({ ...waiting, circuit }, now + 100).retry.at).toBe(now + 1250);
    }
  });

  it("uses a relative fallback but never advertises an invalid or past retry time", () => {
    for (const cooldownUntil of [undefined, "invalid", 9e15, now - 1000]) {
      const circuit = { open: true, cooldownUntil };
      expect(infiniteView({ ...waiting, circuit }, now)).toMatchObject({ ready: false, retry: null });
      expect(infiniteView({ ...waiting, circuit: { ...circuit, cooldownRemainingMs: 1000 } }, now).retry.at).toBe(now + 1000);
    }
  });
});

describe("OpenCode Infinite retry countdown", () => {
  afterEach(() => vi.useRealTimers());

  it.each([-3600000, 3600000])("rechecks at expiry with %i ms of client clock skew even for short waits", skew => {
    vi.useFakeTimers({ now: now + skew });
    const { retry } = infiniteView(waiting);
    expect(retry.iso).toBe("2026-01-01T10:20:31.250Z");
    const tick = vi.fn(), refresh = vi.fn();
    watchRetry(retry.at, tick, refresh);
    expect(tick).toHaveBeenLastCalledWith("2 giây");
    vi.advanceTimersByTime(1249);
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("rounds up, rechecks exactly once on expiry and never announces zero early", () => {
    vi.useFakeTimers({ now });
    const tick = vi.fn(), refresh = vi.fn();
    watchRetry(now + 60250, tick, refresh);
    expect(tick).toHaveBeenLastCalledWith("1 phút 1 giây");
    vi.advanceTimersByTime(60249);
    expect(tick).toHaveBeenLastCalledWith("1 giây");
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("catches up after suspended ticks and cancels a superseded timer", () => {
    vi.useFakeTimers({ now });
    const tick = vi.fn(), refresh = vi.fn();
    const cancel = watchRetry(now + 60000, tick, refresh);
    vi.setSystemTime(now + 56000);
    vi.advanceTimersByTime(1000);
    expect(tick).toHaveBeenLastCalledWith("3 giây");
    cancel();
    vi.advanceTimersByTime(60000);
    expect(refresh).not.toHaveBeenCalled();
  });
});
