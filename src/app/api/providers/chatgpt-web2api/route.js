// src/app/api/providers/chatgpt-web2api/route.js — one-click login, account pool, model/AGY sync & quota for ChatGPT Web (Go).
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { getProviderNodes, addCustomModel } from "@/lib/localDb";
import { startWebLogin, getWebLoginStatus, cancelWebLogin } from "open-sse/services/webLogin.js";

export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);
const DEFAULT_BASE = "http://127.0.0.1:18085";
const LOGIN_KEY = "chatgpt-web";
const PREFIX = "cgw";

function baseUrl() {
  return (process.env.CHATGPT_WEB2API_URL?.trim() || DEFAULT_BASE).replace(/\/+$/, "");
}

function readApiKey() {
  if (process.env.CHATGPT2API_AUTH_KEY?.trim()) return process.env.CHATGPT2API_AUTH_KEY.trim();
  try {
    const file = path.join(os.homedir(), ".config", "chatgpt-web2api", "api.env");
    const txt = fs.readFileSync(file, "utf8");
    const line = txt.split(/\r?\n/).find((l) => l.startsWith("CHATGPT2API_AUTH_KEY="));
    return line ? line.slice("CHATGPT2API_AUTH_KEY=".length).trim() : "";
  } catch {
    return "";
  }
}

function authHeaders(extra = {}) {
  const key = readApiKey();
  return key ? { Authorization: `Bearer ${key}`, ...extra } : { ...extra };
}

function accountKey(token) {
  return crypto.createHash("sha256").update(String(token || "")).digest("hex").slice(0, 12);
}

function prettyChatGptLabel(modelId) {
  const clean = String(modelId || "")
    .split("-")
    .map((p) => (!p ? "" : /^gpt$/i.test(p) ? "GPT" : /^\d/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");
  return `✦ ChatGPT Web · ${clean || modelId}`;
}

async function fetchJson(url, opts = {}, timeoutMs = 15000) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text().catch(() => "");
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { ok: res.ok, status: res.status, data, text };
}

async function findNode() {
  const nodes = await getProviderNodes({ type: "openai-compatible" }).catch(() => []);
  return nodes.find((n) => n.prefix === PREFIX || String(n.baseUrl || "").includes(":18085")) || null;
}

function syncModelsToAgyByomConfig(models) {
  const cfgPath = path.join(os.homedir(), ".config", "agy-byom", "config.json");
  if (!fs.existsSync(cfgPath)) return { synced: false, reason: "agy-byom config not found" };
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  const vela = (cfg.providers || []).find((p) => p.id === "vela");
  if (!vela) return { synced: false, reason: "vela provider missing in agy-byom config" };

  const existingById = new Map(
    (vela.models || [])
      .filter((m) => String(m.id || "").startsWith(`${PREFIX}/`))
      .map((m) => [m.id, m])
  );
  const kept = (vela.models || []).filter((m) => !String(m.id || "").startsWith(`${PREFIX}/`));
  const updated = [];
  for (const modelId of models) {
    if (/image|audio|tts|whisper|transcribe/i.test(modelId)) continue;
    const refId = `${PREFIX}/${modelId}`;
    const prev = existingById.get(refId);
    updated.push({
      ...(prev || {}),
      id: refId,
      alias: prev?.alias || refId.replace(/[^a-zA-Z0-9._-]/g, "-"),
      name: prettyChatGptLabel(modelId),
      enabled: prev?.enabled ?? true,
      hidden: prev?.hidden ?? false,
      inputs: ["text", "image"],
      reasoning: true,
      thinking: { mode: "enabled", efforts: ["low", "medium", "high"], defaultLevel: "medium" },
      contextWindow: 200000,
      maxTokens: 65536,
      defaultMaxOut: 16384,
      supportsTools: true,
    });
  }

  vela.models = [...kept, ...updated];
  const tmpPath = `${cfgPath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(cfg, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmpPath, cfgPath);
  return { synced: true, count: updated.length, modelIds: updated.map((m) => m.id) };
}

async function syncAllTargets({ restartAgyByom = true } = {}) {
  const res = await fetchJson(`${baseUrl()}/v1/models`, { headers: authHeaders() }, 10000);
  if (!res.ok || !Array.isArray(res.data?.data)) {
    return { ok: false, models: [], error: res.data?.error?.message || res.text || `HTTP ${res.status}` };
  }
  const models = res.data.data.map((m) => m.id).filter(Boolean);
  const node = await findNode();
  if (node && typeof addCustomModel === "function") {
    for (const id of models) {
      await addCustomModel({ providerAlias: node.id, id, type: "llm", name: id }).catch(() => {});
    }
  }
  let agy = { synced: false };
  if (models.length > 0) {
    try {
      agy = syncModelsToAgyByomConfig(models);
      if (agy.synced) {
        const bin = path.join(os.homedir(), ".local", "bin", "agy-byom");
        await execFileAsync(fs.existsSync(bin) ? bin : "agy-byom", ["sync-antigravity"], { timeout: 20000 });
        if (restartAgyByom) {
          await execFileAsync("systemctl", ["--user", "restart", "agy-byom.service"], { timeout: 15000 }).catch(() => {});
        }
        agy.antigravitySynced = true;
      }
    } catch (e) {
      agy.antigravitySynced = false;
      agy.error = e?.message || String(e);
    }
  }
  return { ok: true, models, nodeId: node?.id || null, agy };
}

function parseAccountPayload(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;
  if (text.startsWith("{")) {
    try {
      const obj = JSON.parse(text);
      const token = obj.access_token || obj.accessToken;
      if (typeof token === "string" && token.trim()) {
        return {
          access_token: token.trim(),
          ...(obj.refresh_token || obj.refreshToken ? { refresh_token: obj.refresh_token || obj.refreshToken } : {}),
          ...(obj.id_token || obj.idToken ? { id_token: obj.id_token || obj.idToken } : {}),
          ...(obj.email || obj.user?.email ? { email: obj.email || obj.user?.email } : {}),
          ...(obj.account_id || obj.account?.id ? { account_id: obj.account_id || obj.account?.id } : {}),
          ...(obj.type ? { type: obj.type } : {}),
        };
      }
    } catch {
      return null;
    }
  }
  return { access_token: text };
}

function mapAccounts(rawItems) {
  // Never leak access_token / refresh_token / id_token to the browser.
  return (Array.isArray(rawItems) ? rawItems : []).map((acc) => {
    const eff = String(acc.effective_status || acc.status || "").trim();
    const isOk = eff === "正常" || eff.toLowerCase() === "ok" || eff.toLowerCase() === "normal" || (!acc.last_error && eff !== "异常" && eff !== "禁用" && eff !== "限流");
    const quota = Number(acc.quota || 0);
    const remaining = Number(acc.remaining || 0);
    const windows = [];
    if (quota > 0) {
      windows.push({
        window: "quota",
        used: Math.max(0, quota - remaining),
        total: quota,
        remaining,
        resetsAt: acc.reset_after || null,
      });
    }
    if (Number(acc.daily_image_limit || 0) > 0) {
      const total = Number(acc.daily_image_limit);
      const used = Number(acc.daily_image_count || 0);
      windows.push({
        window: "daily_images",
        used,
        total,
        remaining: Math.max(0, total - used),
        resetsAt: null,
      });
    }
    return {
      id: accountKey(acc.access_token || acc.email || acc.account_id),
      label: acc.email || acc.account_id || `chatgpt-${accountKey(acc.access_token)}`,
      plan: acc.type || "",
      enabled: eff !== "禁用",
      health: isOk ? "ok" : (eff === "禁用" ? "disabled" : "dead"),
      status: eff || "unknown",
      lastError: acc.last_error || acc.cooldown_reason || "",
      windows,
    };
  });
}

async function fetchRawAccounts() {
  return fetchJson(`${baseUrl()}/api/accounts?page=1&page_size=200`, { headers: authHeaders() }, 8000);
}

async function addAccount(payload) {
  return fetchJson(
    `${baseUrl()}/api/accounts`,
    { method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify([payload]) },
    20000
  );
}

async function snapshot() {
  const accRes = await fetchRawAccounts().catch((e) => ({ ok: false, status: 0, data: null, text: e?.message || "Unreachable" }));
  const modelsRes = await fetchJson(`${baseUrl()}/v1/models`, { headers: authHeaders() }, 5000).catch(() => ({ ok: false, data: null }));

  const session = getWebLoginStatus(LOGIN_KEY);
  let syncedNow = false;
  let syncError = null;
  let lastSync = null;
  if (session && session.status === "success" && session.capturedJson?.accessToken && !session._cgwSynced) {
    const cap = session.capturedJson;
    const pushed = await addAccount({
      access_token: cap.accessToken,
      ...(cap.user?.email ? { email: cap.user.email } : {}),
      ...(cap.account?.id ? { account_id: cap.account.id } : {}),
    });
    if (pushed.ok) {
      session._cgwSynced = true;
      session.capturedJson = undefined;
      session.credential = undefined;
      syncedNow = true;
      lastSync = await syncAllTargets({ restartAgyByom: true }).catch(() => null);
    } else {
      syncError = pushed.data?.error || pushed.text || `HTTP ${pushed.status}`;
    }
  }

  const items = mapAccounts(accRes.data?.items);
  const healthyCount = items.filter((i) => i.health === "ok").length;
  return {
    healthy: accRes.ok,
    baseUrl: baseUrl(),
    adminUrl: `${baseUrl()}/`,
    accounts: {
      total: Number(accRes.data?.total ?? items.length),
      healthy: healthyCount,
      items,
    },
    models: Array.isArray(modelsRes.data?.data) ? modelsRes.data.data.map((m) => m.id).filter(Boolean) : [],
    login: session
      ? {
          status: session.status,
          profile: session.profile || null,
          error: syncError || session.error || null,
          synced: Boolean(session._cgwSynced || syncedNow),
        }
      : null,
    lastSync,
    error: accRes.ok ? null : (accRes.text || "chatgpt-web2api unreachable"),
  };
}

export async function GET() {
  try {
    return NextResponse.json(await snapshot());
  } catch (error) {
    return NextResponse.json({ healthy: false, error: error?.message || "Status failed" }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || "").trim();

    if (action === "browser-login") {
      const explicit = String(body?.profile || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
      let profile = explicit || "chatgpt-web";
      if (!explicit && body?.newAccount) {
        profile = `chatgpt-web-${Date.now().toString(36).slice(-4)}`;
      }
      const session = await startWebLogin(LOGIN_KEY, profile);
      session._cgwSynced = false;
      return NextResponse.json({ ok: true, action, profile, ...(await snapshot()) }, { status: 202 });
    }

    if (action === "cancel-login") {
      await cancelWebLogin(LOGIN_KEY);
      return NextResponse.json({ ok: true, action, ...(await snapshot()) });
    }

    if (action === "paste-credential") {
      const payload = parseAccountPayload(body?.credential);
      if (!payload) {
        return NextResponse.json({ ok: false, error: "Cần access_token hoặc JSON từ chatgpt.com/api/auth/session" }, { status: 400 });
      }
      const pushed = await addAccount(payload);
      if (!pushed.ok) {
        return NextResponse.json({ ok: false, error: pushed.data?.error || pushed.text || `HTTP ${pushed.status}`, ...(await snapshot()) }, { status: 502 });
      }
      const sync = await syncAllTargets({ restartAgyByom: true });
      return NextResponse.json({ ok: true, action, syncedModels: sync.models, agy: sync.agy, ...(await snapshot()) });
    }

    if (action === "delete-account") {
      const targetId = String(body?.id || "").trim();
      if (!targetId) return NextResponse.json({ ok: false, error: "Thiếu ID tài khoản" }, { status: 400 });
      const raw = await fetchRawAccounts();
      const hit = (raw.data?.items || []).find((acc) => accountKey(acc.access_token || acc.email || acc.account_id) === targetId);
      if (!hit?.access_token) {
        return NextResponse.json({ ok: false, error: "Không tìm thấy tài khoản" }, { status: 404 });
      }
      const res = await fetchJson(
        `${baseUrl()}/api/accounts`,
        { method: "DELETE", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ tokens: [hit.access_token] }) },
        15000
      );
      return NextResponse.json(
        { ok: res.ok, action, error: res.ok ? null : (res.data?.error || res.text), ...(await snapshot()) },
        { status: res.ok ? 200 : 502 }
      );
    }

    if (action === "refresh") {
      const targetId = String(body?.id || "").trim();
      const raw = await fetchRawAccounts();
      const targets = (raw.data?.items || []).filter((acc) =>
        !targetId || accountKey(acc.access_token || acc.email || acc.account_id) === targetId
      );
      for (const acc of targets) {
        if (!acc.access_token) continue;
        await fetchJson(
          `${baseUrl()}/api/accounts/quota/refresh`,
          { method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ access_token: acc.access_token }) },
          20000
        ).catch(() => {});
      }
      return NextResponse.json({ ok: true, action, ...(await snapshot()) });
    }

    if (action === "sync-models") {
      const sync = await syncAllTargets({ restartAgyByom: true });
      return NextResponse.json(
        { ok: sync.ok, action, syncedModels: sync.models, agy: sync.agy, error: sync.error || null, ...(await snapshot()) },
        { status: sync.ok ? 200 : 502 }
      );
    }

    return NextResponse.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error?.message || "Action failed" }, { status: 500 });
  }
}
