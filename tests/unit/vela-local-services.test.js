import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as version } from "../../src/app/api/version/route.js";
import { POST as update } from "../../src/app/api/version/update/route.js";
import { enableTunnel, getTunnelStatus } from "@/lib/tunnel/cloudflare/manager.js";
import { spawnQuickTunnel, isCloudflaredRunning } from "@/lib/tunnel/cloudflare/cloudflared.js";
import { waitForHealth, probeUrlAlive } from "@/lib/tunnel/cloudflare/healthCheck.js";
import { loadState, saveState } from "@/lib/tunnel/shared/state.js";

vi.mock("@/lib/localDb", () => ({
  getSettings: async () => ({ tunnelEnabled: true }),
  updateSettings: vi.fn(),
}));
vi.mock("@/lib/tunnel/cloudflare/cloudflared.js", () => ({
  isCloudflaredRunning: vi.fn(), spawnQuickTunnel: vi.fn(), killCloudflared: vi.fn(), setUnexpectedExitHandler: vi.fn(),
}));
vi.mock("@/lib/tunnel/cloudflare/healthCheck.js", () => ({ waitForHealth: vi.fn(), probeUrlAlive: vi.fn() }));
vi.mock("@/lib/tunnel/shared/state.js", () => ({
  loadState: vi.fn(), saveState: vi.fn(), generateShortId: () => "label",
}));
vi.mock("@/lib/tunnel/cloudflare/pid.js", () => ({ clearPid: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("Vela local services", () => {
  it("reports only the installed version and refuses automatic updates in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("fetch", vi.fn());
    expect(await (await version()).json()).toEqual({ currentVersion: expect.any(String), latestVersion: null, hasUpdate: false });
    const response = await update();
    expect(response.status).toBe(410);
    expect((await response.json()).success).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps direct tunnel URLs on startup, rotation and reuse without registering them elsewhere", async () => {
    vi.stubEnv("PORT", "21234");
    vi.stubGlobal("fetch", vi.fn());
    const first = "https://one.example.invalid";
    const next = "https://two.example.invalid";
    spawnQuickTunnel.mockResolvedValue({ tunnelUrl: first });
    expect(await enableTunnel()).toMatchObject({ publicUrl: first, tunnelUrl: first });
    expect(spawnQuickTunnel).toHaveBeenCalledWith(21234, expect.any(Function));
    expect(waitForHealth).toHaveBeenCalledWith(first, expect.any(Object));
    await spawnQuickTunnel.mock.calls[0][1](next);
    expect(saveState).toHaveBeenLastCalledWith({ shortId: "label", tunnelUrl: next });
    loadState.mockReturnValue({ shortId: "label", tunnelUrl: next });
    isCloudflaredRunning.mockReturnValue(true);
    probeUrlAlive.mockResolvedValue(true);
    expect(await getTunnelStatus()).toMatchObject({ enabled: true, publicUrl: next });
    expect(await enableTunnel()).toMatchObject({ alreadyRunning: true, publicUrl: next });
    expect(probeUrlAlive).toHaveBeenCalledExactlyOnceWith(next);
    expect(fetch).not.toHaveBeenCalled();
  });
});
