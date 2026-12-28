import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/providers/opencode/infinite/route.js";
import { opencodeInfiniteHealthy, resetOpencodeInfiniteCircuitCache, resetOpencodeInfiniteHealthCache } from "open-sse/services/opencodeInfinite.js";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); resetOpencodeInfiniteCircuitCache(); });
it("reports an intentionally disabled OpenCode Infinite sidecar without sending requests", async () => {
  vi.stubEnv("OPENCODE_INFINITE", "0");
  vi.stubEnv("OPENCODE_INFINITE_CIRCUIT_FILE", "/nonexistent/vela-fixture.json");
  vi.stubGlobal("fetch", vi.fn());
  const response = await GET();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ enabled:false, healthy:false });
  expect(fetch).not.toHaveBeenCalled();
});

describe("OpenCode Infinite status and disabled controls", () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-status-"));
    fs.writeFileSync(path.join(dir, "control.token"), "a".repeat(64));
    vi.stubEnv("INFINITE_STATE_DIR", dir);
    vi.stubEnv("OPENCODE_INFINITE_CIRCUIT_FILE", path.join(dir, "circuit.json"));
    vi.stubEnv("OPENCODE_INFINITE", "1");
    vi.stubEnv("OPENCODE_INFINITE_GATE", "");
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    resetOpencodeInfiniteHealthCache();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each(["OPENCODE_INFINITE", "OPENCODE_INFINITE_GATE"])("respects disabled %s even with a local token", async (setting) => {
    vi.stubEnv(setting, "off");
    expect(await (await GET()).json()).toMatchObject({
      enabled: false, healthy: false, gateUrl: "", status: { ok: false, message: expect.stringMatching(/disabled/i) },
    });
    const action = await POST(new Request("http://localhost/", { method: "POST", body: JSON.stringify({ action: "reset-circuit" }) }));
    expect(action.status).toBe(409);
    expect(fs.existsSync(path.join(dir, "circuit.json"))).toBe(false);
    expect(await opencodeInfiniteHealthy()).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [503, '{"ok":true,"mode":"DIRECT"}'], [401, '{"control":true}'], [200, '<html>not JSON</html>'],
    [200, '[]'], [200, '{}'], [200, '{"error":"failed","mode":"DIRECT"}'], [200, '{"ok":false,"mode":"DIRECT"}'],
  ])("rejects non-operational status (%s, %s)", async (status, body) => {
    fetch.mockImplementation(async () => new Response(body, { status }));
    const data = await (await GET()).json();
    expect(data).toMatchObject({ enabled: true, healthy: false, status: { ok: false } });
    if (status >= 400) expect(data.status.message).toContain(String(status));
    expect(await opencodeInfiniteHealthy()).toBe(false);
  });

  it("does not extend the cooldown on further errors or display a stale streak after expiry", async () => {
    const { opencodeInfiniteCircuitStatus, recordOpencodeInfiniteLimit } = await import("open-sse/services/opencodeInfinite.js");
    vi.stubEnv("OPENCODE_INFINITE_LIMIT_STREAK", "2");
    vi.stubEnv("OPENCODE_INFINITE_COOLDOWN_MS", "1000");
    expect(recordOpencodeInfiniteLimit(1000)).toMatchObject({ streak: 1, tripped: false });
    expect(recordOpencodeInfiniteLimit(2000)).toMatchObject({ streak: 2, cooldownUntil: 3000 });
    expect(recordOpencodeInfiniteLimit(2500)).toMatchObject({ streak: 2, cooldownUntil: 3000 });
    expect(opencodeInfiniteCircuitStatus(3000)).toMatchObject({ streak: 0, open: false });
    expect(recordOpencodeInfiniteLimit(3001)).toMatchObject({ streak: 1, tripped: false });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("accepts a status with no explicit ok flag and refreshes persisted circuit changes", async () => {
    fetch.mockImplementation(async () => Response.json({ mode: "DIRECT", active: "DIRECT" }));
    expect(await (await GET()).json()).toMatchObject({ healthy: true, status: { ok: true }, circuit: { streak: 0 } });
    fs.writeFileSync(path.join(dir, "circuit.json"), JSON.stringify({ streak: 6, cooldownUntil: Date.now() + 50000 }));
    expect(await (await GET()).json()).toMatchObject({ healthy: true, circuit: { open: true, streak: 6 } });
  });
});
