import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/providers/opencode/infinite/route.js";
import {
  opencodeInfiniteCircuitStatus, opencodeInfiniteEnabled, opencodeInfiniteGateUrl,
  opencodeInfiniteHealthy, opencodeInfiniteStatus, recordOpencodeInfiniteLimit,
  recordOpencodeInfiniteSuccess, resetOpencodeInfiniteCircuitCache, resetOpencodeInfiniteHealthCache,
} from "open-sse/services/opencodeInfinite.js";

const now = Date.UTC(2026, 0, 1, 1);
let dir, file;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-infinite-"));
  file = path.join(dir, "circuit.json");
  vi.stubEnv("INFINITE_STATE_DIR", dir);
  vi.stubEnv("OPENCODE_INFINITE_CIRCUIT_FILE", file);
  vi.stubEnv("OPENCODE_INFINITE_LIMIT_STREAK", "2");
  vi.stubEnv("OPENCODE_INFINITE_COOLDOWN_MS", "5000");
  vi.stubEnv("OPENCODE_INFINITE", "1");
  vi.stubEnv("OPENCODE_INFINITE_GATE", "");
  vi.stubEnv("OPENCODE_INFINITE_CONTROL", "");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ mode: "DIRECT" })));
});

afterEach(() => {
  resetOpencodeInfiniteCircuitCache();
  resetOpencodeInfiniteHealthCache();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("Infinite cooldown persistence", () => {
  it.each([
    "\t0012 ", "Thu, 01 Jan 2026 01:00:12 GMT", "Thursday, 01-Jan-26 01:00:12 GMT", "Thu Jan  1 01:00:12 2026",
  ])("round-trips Retry-After %s and never shortens a live deadline", header => {
    recordOpencodeInfiniteLimit(now, header);
    resetOpencodeInfiniteCircuitCache();
    recordOpencodeInfiniteLimit(now + 100, "1");
    recordOpencodeInfiniteSuccess();
    expect(opencodeInfiniteCircuitStatus(now + 101)).toMatchObject({ open: true, cooldownRemainingMs: 11899, streak: 1 });
    recordOpencodeInfiniteLimit(now + 1000, "20");
    resetOpencodeInfiniteCircuitCache();
    expect(opencodeInfiniteCircuitStatus(now + 20999)).toMatchObject({ open: true, cooldownRemainingMs: 1 });
    expect(opencodeInfiniteCircuitStatus(now + 21000)).toMatchObject({ open: false, streak: 0, cooldownUntil: 0 });
  });

  it.each([
    "+2099", "-2099", "2099.1", "2099-01-01", "2099-01-01T00:00:00Z", "1, 2099", "1e9", "12\n",
    "99999999999999999999999", "Tue, 31 Feb 2099 23:00:00 GMT", "Fri, 01 Jan 2099 00:00:00 GMT",
    "Thu, 01 Jan 2099 00:00:00 UTC", "Thu, 01 Jan 2026 01:00:00 GMT", "Thursday, 01-Jan-99 00:00:00 GMT",
  ])("does not create or extend a cooldown for invalid or past Retry-After %j", header => {
    expect(recordOpencodeInfiniteLimit(now, header)).toMatchObject({ tripped: false, cooldownUntil: 0 });
    expect(recordOpencodeInfiniteLimit(now, header)).toMatchObject({ tripped: true, cooldownUntil: now + 5000 });
    expect(recordOpencodeInfiniteLimit(now + 1000, header)).toMatchObject({ streak: 2, cooldownUntil: now + 5000 });
  });

  it("ignores corrupt fields and out-of-range durations, but retains a valid persisted deadline", () => {
    fs.writeFileSync(file, JSON.stringify({ streak: 1e80, cooldownUntil: 1e80 }));
    expect(opencodeInfiniteCircuitStatus()).toMatchObject({ open: false, streak: 0, cooldownUntil: 0 });
    fs.writeFileSync(file, JSON.stringify({ streak: -1, cooldownUntil: now + 1000 }));
    expect(opencodeInfiniteCircuitStatus()).toMatchObject({ open: true, streak: 0, cooldownRemainingMs: 1000 });
    vi.stubEnv("OPENCODE_INFINITE_COOLDOWN_MS", "8640000000000000");
    recordOpencodeInfiniteLimit(now + 1000);
    expect(recordOpencodeInfiniteLimit(now + 1000).cooldownUntil).toBe(now + 1000 + 600000);
  });

  it("scopes a failed write's memory fallback to its own circuit file", () => {
    fs.writeFileSync(file, "not a directory");
    vi.stubEnv("OPENCODE_INFINITE_CIRCUIT_FILE", path.join(file, "missing.json"));
    recordOpencodeInfiniteLimit(now, "30");
    expect(opencodeInfiniteCircuitStatus().open).toBe(true);
    vi.stubEnv("OPENCODE_INFINITE_CIRCUIT_FILE", path.join(dir, "other.json"));
    expect(opencodeInfiniteCircuitStatus().open).toBe(false);
  });
});

describe("Infinite configuration and health freshness", () => {
  it("distinguishes missing configuration from a disabled gate without changing opt-in behavior", async () => {
    vi.stubEnv("OPENCODE_INFINITE", "");
    expect(opencodeInfiniteEnabled()).toBe(false);
    expect(await (await GET()).json()).toMatchObject({
      enabled: false, ready: false, status: { ok: false, message: "OpenCode Infinite not configured" },
    });
    vi.stubEnv("OPENCODE_INFINITE", "1");
    expect(opencodeInfiniteGateUrl()).not.toBe("");
    expect(await (await GET()).json()).toMatchObject({
      enabled: true, ready: false, status: { ok: false, message: "OpenCode Infinite not configured" },
    });
    expect(await opencodeInfiniteHealthy()).toBe(false);
    vi.stubEnv("OPENCODE_INFINITE_GATE", "off");
    expect(opencodeInfiniteGateUrl()).toBe("");
    expect(await (await GET()).json()).toMatchObject({
      enabled: false, ready: false, status: { ok: false, message: "OpenCode Infinite disabled" },
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["OPENCODE_INFINITE_CONTROL", "OPENCODE_INFINITE_GATE"])("invalidates cached health on %s changes and TTL expiry", async setting => {
    fs.writeFileSync(path.join(dir, "control.token"), "a".repeat(64));
    expect(await opencodeInfiniteHealthy()).toBe(true);
    vi.setSystemTime(now + 9999);
    expect(await opencodeInfiniteHealthy()).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(now + 10000);
    expect(await opencodeInfiniteHealthy()).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    vi.stubEnv(setting, "http://127.0.0.1:18190");
    fetch.mockResolvedValueOnce(Response.json({ ready: false }));
    expect(await opencodeInfiniteHealthy()).toBe(false);
    expect(await opencodeInfiniteHealthy()).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("drops cached success on configuration loss or a failed live status", async () => {
    const config = path.join(dir, "control.token");
    fs.writeFileSync(config, "a".repeat(64));
    expect(await opencodeInfiniteHealthy()).toBe(true);
    fs.unlinkSync(config);
    expect(await opencodeInfiniteHealthy()).toBe(false);
    fs.writeFileSync(config, "a".repeat(64));
    expect(await opencodeInfiniteHealthy()).toBe(true);
    fetch.mockResolvedValueOnce(Response.json({ ready: false }));
    expect((await opencodeInfiniteStatus()).ok).toBe(false);
    expect(await opencodeInfiniteHealthy()).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("does not let an in-flight success restore a cleared cache", async () => {
    fs.writeFileSync(path.join(dir, "control.token"), "a".repeat(64));
    const first = opencodeInfiniteHealthy();
    resetOpencodeInfiniteHealthCache();
    await first;
    fetch.mockResolvedValueOnce(Response.json({ mode: "DIRECT", ready: false }));
    expect(await opencodeInfiniteHealthy()).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
