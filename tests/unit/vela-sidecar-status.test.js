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

describe("OpenCode Infinite readiness and rate limits", () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-cooldown-"));
    vi.stubEnv("INFINITE_STATE_DIR", dir);
    vi.stubEnv("OPENCODE_INFINITE_CIRCUIT_FILE", path.join(dir, "circuit.json"));
    vi.stubEnv("OPENCODE_INFINITE", "1");
    vi.stubEnv("OPENCODE_INFINITE_GATE", "");
    fs.writeFileSync(path.join(dir, "control.token"), "b".repeat(64));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ mode: "DIRECT", ok: true })));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T01:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    resetOpencodeInfiniteHealthCache();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it.each(["12", "Thu, 01 Jan 2026 01:00:12 GMT"])("persists Retry-After %s, blocks mutations and expires automatically", async header => {
    const { recordOpencodeInfiniteLimit, recordOpencodeInfiniteSuccess } = await import("open-sse/services/opencodeInfinite.js");
    const now = Date.now();
    recordOpencodeInfiniteLimit(now, header);
    resetOpencodeInfiniteCircuitCache();
    recordOpencodeInfiniteSuccess();
    const data = await (await GET()).json();
    expect(data).toMatchObject({ healthy: true, ready: false, circuit: { open: true, cooldownRemainingMs: 12000 } });
    const modeRes = await POST(new Request("http://localhost/", { method: "POST", body: JSON.stringify({ action: "mode", mode: "TOR" }) }));
    expect(modeRes.status).toBe(429);
    expect(modeRes.headers.get("retry-after")).toBe("12");
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(now + 12000);
    expect(await (await GET()).json()).toMatchObject({ ready: true, circuit: { open: false, streak: 0 } });
  });

  it("allows reset-circuit during an open cooldown and clears the circuit", async () => {
    const { recordOpencodeInfiniteLimit } = await import("open-sse/services/opencodeInfinite.js");
    recordOpencodeInfiniteLimit(Date.now(), "120");
    const reset = await POST(new Request("http://localhost/", { method: "POST", body: JSON.stringify({ action: "reset-circuit" }) }));
    expect(reset.status).toBe(200);
    expect(await reset.json()).toMatchObject({ ok: true, action: "reset-circuit", ready: true, circuit: { open: false, streak: 0 } });
  });
  it.each([{ ready: false }, { healthy: false }, { recovering: true }, { rotating: true }, { blocked: true }])("does not treat %j as ready or cache failure after recovery", async state => {
    fetch.mockResolvedValueOnce(Response.json({ mode: "DIRECT", ...state }));
    expect(await opencodeInfiniteHealthy()).toBe(false);
    expect(await opencodeInfiniteHealthy()).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("allows manual rotate during an open cooldown and resets the circuit on success", async () => {
    const { recordOpencodeInfiniteLimit } = await import("open-sse/services/opencodeInfinite.js");
    recordOpencodeInfiniteLimit(Date.now(), "120");
    fetch.mockImplementation(async (url) => {
      if (String(url).includes("/rotate?attempts=1")) {
        return Response.json({ ok: true, ip: "2a09::99", message: "WARP active" });
      }
      return Response.json({ mode: "WARP", ok: true, ip: "2a09::99", controlProtocol: 2 });
    });
    const res = await POST(new Request("http://localhost/", { method: "POST", body: JSON.stringify({ action: "rotate" }) }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, ready: true, circuit: { open: false, streak: 0 } });
  });

  it("deduplicates concurrent auto-rotations via single-flight and detaches aborted waiters", async () => {
    const { opencodeInfiniteRotateForLimit } = await import("open-sse/services/opencodeInfinite.js");
    let calls = 0;
    const gate = Promise.withResolvers();
    fetch.mockImplementation(async () => {
      calls++;
      await gate.promise;
      return Response.json({ ok: true, ip: "2a09::42" });
    });
    const ac = new AbortController();
    const first = opencodeInfiniteRotateForLimit({ signal: ac.signal });
    const second = opencodeInfiniteRotateForLimit({});
    ac.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    gate.resolve();
    expect(await second).toMatchObject({ ok: true, ip: "2a09::42" });
    expect(calls).toBe(1);
  });

  it("surfaces blocked fail-closed status and controlProtocol 2 safely", async () => {
    fetch.mockResolvedValueOnce(Response.json({ mode: "AUTO", blocked: true, controlProtocol: 2 }));
    expect(await (await GET()).json()).toMatchObject({
      enabled: true, healthy: false, ready: false, status: { ok: false, blocked: true },
    });
    fetch.mockResolvedValueOnce(Response.json({ mode: "WARP", blocked: false, controlProtocol: 2 }));
    expect(await (await GET()).json()).toMatchObject({
      enabled: true, healthy: true, ready: true, status: { ok: true, blocked: false, controlProtocol: 2 },
    });
  });
});
