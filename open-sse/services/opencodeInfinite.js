// open-sse/services/opencodeInfinite.js
// Loopback client for the OpenCode Infinite sidecar (gate proxy + IP rotation control API).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_CONTROL = "http://127.0.0.1:18130";
const DEFAULT_GATE = "http://127.0.0.1:18120";
const TOKEN_RE = /^[0-9a-f]{64}$/;
const HEALTH_TTL_MS = 10000;
const DEFAULT_LIMIT_STREAK = 6;
const DEFAULT_COOLDOWN_MS = 10 * 60 * 1000;
const DEFAULT_AUTO_ROTATE_ATTEMPTS = 3;
const MAX_AUTO_ROTATE_ATTEMPTS = 10;
const MAX_DATE_MS = 8640000000000000; // ECMAScript Date range

let _health = null;
let _circuit = null;
let _pendingRotation = null;

function env(name) {
  const v = process.env[name];
  return typeof v === "string" && v.trim() ? v.trim() : "";
}

function limitStreakThreshold() {
  const n = parseInt(env("OPENCODE_INFINITE_LIMIT_STREAK"), 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_LIMIT_STREAK;
}

function validDeadline(ms) {
  return Number.isSafeInteger(ms) && ms >= 0 && ms <= MAX_DATE_MS;
}

function cooldownDurationMs(now) {
  const raw = env("OPENCODE_INFINITE_COOLDOWN_MS");
  const n = Number(raw);
  return /^\d+$/.test(raw) && validDeadline(now + n) ? n : DEFAULT_COOLDOWN_MS;
}

function circuitFile() {
  const explicit = env("OPENCODE_INFINITE_CIRCUIT_FILE");
  if (explicit) return explicit;
  return path.join(stateDir(), "vela-circuit.json");
}

function loadCircuit() {
  // The dashboard and the executor may have separate module instances.
  // Only keep a local override if persisting the most recent change failed.
  const file = circuitFile();
  if (_circuit?.file === file) return _circuit.state;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return {
      streak: Number.isSafeInteger(raw?.streak) && raw.streak > 0 ? raw.streak : 0,
      cooldownUntil: validDeadline(raw?.cooldownUntil) ? raw.cooldownUntil : 0,
    };
  } catch {
    return { streak: 0, cooldownUntil: 0 };
  }
}

function saveCircuit(state) {
  const file = circuitFile();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + "." + process.pid + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(tmp, file);
    _circuit = null;
  } catch {
    _circuit = { file, state };
  }
}

function currentCircuit(now) {
  const state = loadCircuit();
  return state.cooldownUntil > 0 && state.cooldownUntil <= now
    ? { streak: 0, cooldownUntil: 0 }
    : state;
}

function httpDateMs(raw, now) {
  // Normalize the two obsolete HTTP-date forms to IMF-fixdate before validating.
  const rfc850 = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\d{2})-(\w{3})-(\d{2}) (\d{2}:\d{2}:\d{2}) GMT$/.exec(raw);
  const asctime = /^(\w{3}) (\w{3}) ( \d|\d{2}) (\d{2}:\d{2}:\d{2}) (\d{4})$/.exec(raw);
  let cutoff;
  if (rfc850) {
    const [, weekday, day, month, yy, time] = rfc850;
    // RFC 9110: two-digit years more than 50 years ahead refer to the past.
    cutoff = new Date(now);
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() + 50);
    const maxYear = cutoff.getUTCFullYear();
    const year = maxYear - ((maxYear - Number(yy)) % 100);
    raw = `${weekday.slice(0, 3)}, ${day} ${month} ${year} ${time} GMT`;
  } else if (asctime) {
    const [, weekday, month, day, time, year] = asctime;
    raw = `${weekday}, ${day.replace(" ", "0")} ${month} ${year} ${time} GMT`;
  }
  // Date.parse alone normalizes impossible dates and accepts non-HTTP formats.
  if (raw.length !== 29) return 0;
  const date = new Date(raw);
  if (date.toUTCString() !== raw || (cutoff && date > cutoff)) return 0;
  return date.getTime();
}

function retryDeadline(value, now) {
  if (typeof value !== "string" && typeof value !== "number") return 0;
  const header = String(value);
  if (/[^\w,: \t-]/.test(header)) return 0;
  const raw = header.trim();
  if (!raw) return 0;
  const time = /^\d+$/.test(raw) ? now + Number(raw) * 1000 : httpDateMs(raw, now);
  return validDeadline(time) && time > now ? time : 0;
}

export function recordOpencodeInfiniteLimit(now = Date.now(), retryAfter = null) {
  const state = currentCircuit(now);
  const until = retryDeadline(retryAfter, now);
  if (state.cooldownUntil > now) {
    if (until > state.cooldownUntil) saveCircuit({ ...state, cooldownUntil: until });
    return { ...state, cooldownUntil: Math.max(until, state.cooldownUntil), tripped: true };
  }
  const streak = Math.min(state.streak + 1, Number.MAX_SAFE_INTEGER);
  const threshold = limitStreakThreshold();
  const cooldownUntil = until || (streak >= threshold ? now + cooldownDurationMs(now) : 0);
  saveCircuit({ streak, cooldownUntil });
  return { streak, cooldownUntil, tripped: cooldownUntil > now };
}

export function recordOpencodeInfiniteSuccess() {
  const state = loadCircuit();
  // A success from an older in-flight request must not erase a newer limit.
  if (state.cooldownUntil > Date.now() || (state.streak === 0 && state.cooldownUntil === 0)) return;
  saveCircuit({ streak: 0, cooldownUntil: 0 });
}

export function resetOpencodeInfiniteCircuitCache() {
  _circuit = null;
}

export function opencodeInfiniteCircuitStatus(now = Date.now()) {
  const state = currentCircuit(now);
  return {
    streak: state.streak,
    threshold: limitStreakThreshold(),
    cooldownUntil: state.cooldownUntil,
    cooldownRemainingMs: Math.max(0, state.cooldownUntil - now),
    open: state.cooldownUntil > now,
  };
}

function stateDir() {
  const explicit = env("INFINITE_STATE_DIR");
  if (explicit) return explicit;
  if (process.platform === "win32") {
    return path.join(
      process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"),
      "opencode-infinite-plugin"
    );
  }
  return path.join(
    process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"),
    "opencode-infinite-plugin"
  );
}

function readToken() {
  const file = path.join(stateDir(), "control.token");
  try {
    const token = fs.readFileSync(file, "utf8").trim();
    return TOKEN_RE.test(token) ? token : "";
  } catch {
    return "";
  }
}

function explicitlyDisabled() {
  return ["off", "false", "0", "direct", "none"].includes(env("OPENCODE_INFINITE_GATE").toLowerCase()) ||
    ["0", "false", "off", "no"].includes(env("OPENCODE_INFINITE").toLowerCase());
}

export function opencodeInfiniteEnabled() {
  if (explicitlyDisabled()) return false;
  const flag = env("OPENCODE_INFINITE").toLowerCase();
  if (flag === "1" || flag === "true" || flag === "on" || flag === "yes") return true;
  return !!readToken();
}

export function opencodeInfiniteGateUrl() {
  if (!opencodeInfiniteEnabled()) return "";
  return env("OPENCODE_INFINITE_GATE") || DEFAULT_GATE;
}

export function opencodeInfiniteControlUrl() {
  return env("OPENCODE_INFINITE_CONTROL") || DEFAULT_CONTROL;
}

async function control(route, { method = "GET", body, timeoutMs = 300000, signal = null } = {}) {
  const token = readToken();
  if (!token) {
    return { ok: false, message: "opencode-infinite control token not found (is the sidecar running?)" };
  }
  const headers = { Authorization: `Bearer ${token}` };
  let payload;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  try {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const reqSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
    const res = await fetch(`${opencodeInfiniteControlUrl()}${route}`, {
      method,
      headers,
      body: payload,
      signal: reqSignal,
      redirect: "error",
      cache: "no-store",
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, message: `OpenCode Infinite: HTTP ${res.status}` };
    if (!json || typeof json !== "object" || Array.isArray(json)) {
      return { ok: false, message: "Invalid OpenCode Infinite response" };
    }
    if (json.error || (json.ok !== undefined && json.ok !== true)) {
      return { ok: false, message: typeof json.message === "string" ? json.message : "OpenCode Infinite request failed" };
    }
    return json;
  } catch (error) {
    return { ok: false, message: error?.message || String(error) };
  }
}

async function readStatus() {
  const status = await control("/status", { timeoutMs: 1500 });
  if (status.ok === false) return status;
  if (status.healthy === false || status.ready === false || status.recovering || status.rotating || status.blocked === true) {
    return {
      ok: false,
      ...(status.blocked === true ? { blocked: true } : {}),
      message: "OpenCode Infinite chưa sẵn sàng. Hãy kiểm tra lại sau.",
    };
  }
  if (!(typeof status.mode === "string" && status.mode.trim()) && !status.control) {
    return { ok: false, message: "Invalid OpenCode Infinite status" };
  }
  return { ...status, ok: true };
}

export async function opencodeInfiniteStatus() {
  resetOpencodeInfiniteHealthCache();
  if (explicitlyDisabled()) return { ok: false, message: "OpenCode Infinite disabled" };
  if (!readToken()) return { ok: false, message: "OpenCode Infinite not configured" };
  return readStatus();
}

function healthKey() {
  if (explicitlyDisabled() || !readToken()) return "";
  return JSON.stringify([stateDir(), env("OPENCODE_INFINITE_GATE") || DEFAULT_GATE, opencodeInfiniteControlUrl()]);
}

export async function opencodeInfiniteHealthy() {
  const key = healthKey();
  if (!key) {
    resetOpencodeInfiniteHealthCache();
    return false;
  }
  const now = Date.now();
  if (_health?.ok && _health.key === key && now >= _health.at && now - _health.at < HEALTH_TTL_MS) return true;
  // A late response must not re-populate a reset or superseded cache entry.
  const probe = { key, at: now, ok: false };
  _health = probe;
  const status = await readStatus();
  probe.ok = status.ok === true && key === healthKey();
  return probe.ok;
}

export function resetOpencodeInfiniteHealthCache() {
  _health = null;
}

export function opencodeInfiniteAutoRotateEnabled() {
  if (!opencodeInfiniteEnabled()) return false;
  return !["0", "false", "off", "no"].includes(env("OPENCODE_INFINITE_AUTO_ROTATE").toLowerCase());
}

export function opencodeInfiniteAutoRotateAttempts() {
  const raw = env("OPENCODE_INFINITE_AUTO_ROTATE_ATTEMPTS");
  if (!raw) return DEFAULT_AUTO_ROTATE_ATTEMPTS;
  if (!/^\d+$/.test(raw)) return DEFAULT_AUTO_ROTATE_ATTEMPTS;
  return Math.min(Number(raw), MAX_AUTO_ROTATE_ATTEMPTS);
}

export async function opencodeInfiniteRotate(reason = "free-limit", signal = null, options = {}) {
  const attempts = Number.isInteger(options?.attempts) && options.attempts > 0
    ? Math.min(options.attempts, 15) : 0;
  const route = attempts ? `/rotate?attempts=${attempts}` : "/rotate";
  const timeoutMs = Number.isInteger(options?.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs : 60000;
  const result = await control(route, { method: "POST", timeoutMs, signal });
  if (result?.ok !== false) resetOpencodeInfiniteHealthCache();
  if (result?.ok === false && !result.message) result.message = `rotate failed (${reason})`;
  return result;
}

function abortError() {
  return new DOMException("The operation was aborted.", "AbortError");
}

function raceAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  const { promise: aborted, reject } = Promise.withResolvers();
  const onAbort = () => reject(abortError());
  signal.addEventListener("abort", onAbort, { once: true });
  return Promise.race([promise, aborted]).finally(() => {
    signal.removeEventListener("abort", onAbort);
  });
}

// Single-flight rotation shared across concurrent requests hitting FreeUsageLimitError.
// Caller abort signals only detach the waiter instead of cancelling the rotation for peers.
export async function opencodeInfiniteRotateForLimit({ signal = null, reason = "free-limit", attempts = 1 } = {}) {
  if (signal?.aborted) throw abortError();
  if (!_pendingRotation) {
    const run = opencodeInfiniteRotate(reason, null, { attempts, timeoutMs: 30000 })
      .catch((error) => ({ ok: false, message: error?.message || String(error) }))
      .finally(() => {
        resetOpencodeInfiniteHealthCache();
        if (_pendingRotation === run) _pendingRotation = null;
      });
    _pendingRotation = run;
  }
  return raceAbort(_pendingRotation, signal);
}

export async function opencodeInfiniteNewIp(reason = "free-limit") {
  const result = await control("/new-ip", { method: "POST", timeoutMs: 300000 });
  if (result?.ok === false && !result.message) result.message = `new-ip failed (${reason})`;
  return result;
}

export async function opencodeInfinitePrepare() {
  return control("/prepare", { method: "POST", timeoutMs: 120000 });
}

const ALLOWED_MODES = new Set(["WARP", "TOR", "DIRECT", "AUTO", "NONE"]);

export async function opencodeInfiniteSetMode(mode, signal = null) {
  const normalized = String(mode || "").trim().toUpperCase();
  if (!ALLOWED_MODES.has(normalized)) {
    return { ok: false, message: `Unsupported mode: ${mode}` };
  }
  return control(`/mode?mode=${encodeURIComponent(normalized)}`, { method: "POST", timeoutMs: 60000, signal });
}

export function opencodeInfiniteResetCircuit() {
  saveCircuit({ streak: 0, cooldownUntil: 0 });
  return opencodeInfiniteCircuitStatus();
}

export function isOpencodeInfiniteLimitText(text) {
  const t = typeof text === "string" ? text.toLowerCase() : "";
  return (
    t.includes("freeusagelimiterror") ||
    t.includes("free usage limit") ||
    t.includes("free-limit") ||
    t.includes("ratelimitexceeded") ||
    t.includes("rate_limit_exceeded") ||
    t.includes("rate limit exceeded") ||
    t.includes("too many requests") ||
    t.includes("free tier") ||
    t.includes("usage limit")
  );
}
