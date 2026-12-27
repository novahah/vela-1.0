import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as status } from "@/app/api/tunnel/status/route.js";
import { GET as check } from "@/app/api/tunnel/tailscale-check/route.js";
import { POST as install } from "@/app/api/tunnel/tailscale-install/route.js";
import { POST as enable } from "@/app/api/tunnel/enable/route.js";
import { POST as disable } from "@/app/api/tunnel/disable/route.js";
import { POST as enableTs } from "@/app/api/tunnel/tailscale-enable/route.js";
import { POST as disableTs } from "@/app/api/tunnel/tailscale-disable/route.js";
import { getSettings, updateSettings } from "@/lib/localDb";

vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn().mockResolvedValue(Object.freeze({
    tunnelEnabled: true, tailscaleEnabled: true, requireApiKey: true,
    tunnelUrl: "https://old.example.invalid", tailscaleUrl: "https://old-ts.example.invalid",
  })),
  updateSettings: vi.fn(), cleanupProviderConnections: vi.fn(), getApiKeys: vi.fn(),
}));
vi.mock("@/mitm/manager", () => ({ initDbHooks: vi.fn() }));
vi.mock("@/lib/mitmAliasCache", () => ({ syncToJson: vi.fn() }));
vi.mock("@/lib/mcp/stdioSseBridge", () => ({ killAllBridges: vi.fn() }));
vi.mock("@/sse/services/backgroundTokenRefresh.js", () => ({ startBackgroundTokenRefresh: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("Vela local API only", () => {
  it("returns disabled status without reading or exposing saved addresses", async () => {
    const response = await status();
    expect(response.status).toBe(200);
    const off = { enabled: false, settingsEnabled: false, running: false, tunnelUrl: "" };
    expect(await response.json()).toEqual({
      tunnel: { ...off, publicUrl: "", shortId: "" },
      tailscale: { ...off, loggedIn: false },
      download: { downloading: false, progress: 0 },
    });
    expect(getSettings).not.toHaveBeenCalled();
  });

  it.each([
    ["enable", enable], ["disable", disable], ["tailscale-check", check],
    ["tailscale-install", install], ["tailscale-enable", enableTs], ["tailscale-disable", disableTs],
  ])("retires %s without processing input or changing settings", async (_name, handler) => {
    const request = { json: vi.fn() };
    const response = await handler(request);
    expect(response.status).toBe(410);
    expect(await response.json()).toMatchObject({ success: false });
    expect(request.json).not.toHaveBeenCalled();
    expect(getSettings).not.toHaveBeenCalled();
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("ignores both legacy enable flags on deferred startup without scheduling monitors", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("__appSingleton", { signalHandlersRegistered: true });
    vi.stubGlobal("fetch", vi.fn());
    vi.stubEnv("MITM_SERVER_PATH", "fixture-only");
    vi.spyOn(process, "setMaxListeners").mockReturnValue(process);
    const { initializeApp } = await import("@/shared/services/initializeApp.js");
    await initializeApp();
    await vi.runOnlyPendingTimersAsync();
    await vi.dynamicImportSettled();
    expect(getSettings).toHaveBeenCalledOnce();
    expect(updateSettings).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retains the local address, key requirement and remote-host warning without tunnel UI", () => {
    const page = readFileSync(new URL("../../src/app/(dashboard)/dashboard/endpoint/EndpointPageClient.js", import.meta.url), "utf8");
    expect(page).not.toMatch(/tunnel|tailscale|cloudflare|endpointPing/i);
    expect(page).toContain("${window.location.origin}/v1");
    expect(page).toContain('fetch("/api/keys")');
    expect(page).toContain("patchSettings({ requireApiKey: value })");
    expect(page).toContain("isRemoteHost && !requireApiKey");
  });
});
