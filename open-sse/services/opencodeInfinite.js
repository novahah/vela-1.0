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

let _health = null;
let _circuit = null;

function env(name) {
  const v = process.env[name];
  return typeof v === "string" && v.trim() ? v.trim() : "";
}

function limitStreakThreshold() {
  const n = parseInt(env("OPENCODE_INFINITE_LIMIT_STREAK"), 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_LIMIT_STREAK;
}

function cooldownDurationMs() {
  const n = parseInt(env("OPENCODE_INFINITE_COOLDOWN_MS"), 10);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_COOLDOWN_MS;
}

function circuitFile() {
  const explicit = env("OPENCODE_INFINITE_CIRCUIT_FILE");
  if (explicit) return explicit;
  return path.join(stateDir(), "vela-circuit.json");
}

function loadCircuit() {
  // The dashboard and the executor may have separate module instances.
  // Only keep a local override if persisting the most recent change failed.
  if (_circuit) return _circuit;
  try {
    const raw = JSON.parse(fs.readFileSync(circuitFile(), "utf8"));
    return {
      streak: Number.isFinite(raw?.streak) ? Math.max(0, Math.floor(raw.streak)) : 0,
      cooldownUntil: Number.isFinite(raw?.cooldownUntil) ? raw.cooldownUntil : 0,
    };
  } catch {
    return { streak: 0, cooldownUntil: 0 };
  }
}

function saveCircuit(state) {
  try {
    const file = circuitFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + "." + process.pid + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(tmp, file);
    _circuit = null;
  } catch {
    _circuit = state;
  }
}

function currentCircuit(now) {
  const state = loadCircuit();
  return state.cooldownUntil > 0 && state.cooldownUntil <= now
    ? { streak: 0, cooldownUntil: 0 }
    : state;
}

function retryDeadline(value, now) {
  const raw = String(value ?? "").trim();
  if (!raw) return 0;
  const time = /^\d+$/.test(raw) ? now + Number(raw) * 1000 : Date.parse(raw);
  return Number.isSafeInteger(time) && time > now && time <= 8640000000000000 ? time : 0;
}

export function recordOpencodeInfiniteLimit(now = Date.now(), retryAfter = null) {
  const state = currentCircuit(now);
  const until = retryDeadline(retryAfter, now);
  if (state.cooldownUntil > now) {
    if (until > state.cooldownUntil) saveCircuit({ ...state, cooldownUntil: until });
    return { ...state, cooldownUntil: Math.max(until, state.cooldownUntil), tripped: true };
  }
  const streak = state.streak + 1;
  const threshold = limitStreakThreshold();
  const cooldownUntil = until || (streak >= threshold ? now + cooldownDurationMs() : 0);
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

export function opencodeInfiniteEnabled() {
  if (["off", "false", "0", "direct", "none"].includes(env("OPENCODE_INFINITE_GATE").toLowerCase())) return false;
  const flag = env("OPENCODE_INFINITE").toLowerCase();
  if (flag === "0" || flag === "false" || flag === "off" || flag === "no") return false;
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

export async function opencodeInfiniteStatus() {
  if (!opencodeInfiniteEnabled()) return { ok: false, message: "OpenCode Infinite disabled" };
  const status = await control("/status", { timeoutMs: 1500 });
  if (status.ok === false) return status;
  if (status.healthy === false || status.ready === false || status.recovering || status.rotating) {
    return { ok: false, message: "OpenCode Infinite chưa sẵn sàng. Hãy kiểm tra lại sau." };
  }
  if (!(typeof status.mode === "string" && status.mode.trim()) && !status.control) {
    return { ok: false, message: "Invalid OpenCode Infinite status" };
  }
  return { ...status, ok: true };
}

export async function opencodeInfiniteHealthy() {
  if (!opencodeInfiniteEnabled()) return false;
  const now = Date.now();
  if (_health && now >= _health.at && now - _health.at < HEALTH_TTL_MS) return _health.ok;
  const s = await opencodeInfiniteStatus();
  _health = s.ok === true ? { ok: true, at: now } : null;
  return s.ok === true;
}

export function resetOpencodeInfiniteHealthCache() {
  _health = null;
}

export async function opencodeInfiniteRotate(reason = "free-limit", signal = null) {
  const result = await control("/rotate", { method: "POST", timeoutMs: 60000, signal });
  if (result?.ok === false && !result.message) result.message = `rotate failed (${reason})`;
  return result;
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
    t.includes("ratelimitexceeded")
  );
}
