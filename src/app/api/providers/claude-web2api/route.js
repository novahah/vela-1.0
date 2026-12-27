// src/app/api/providers/claude-web2api/route.js — one-click login, account pool, model/AGY sync & quota for Claude Web (Go).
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
const DEFAULT_BASE = "http://127.0.0.1:8787";
const LOGIN_KEY = "claude-web";
const PREFIX = "cw";

function baseUrl() {
  return (process.env.CLAUDE_WEB2API_URL?.trim() || DEFAULT_BASE).replace(/\/+$/, "");
}

function readApiKey() {
  if (process.env.CLAUDE_WEB2API_KEY?.trim()) return process.env.CLAUDE_WEB2API_KEY.trim();
  try {
    const file = path.join(os.homedir(), ".config", "claude-web2api", "api.env");
    const txt = fs.readFileSync(file, "utf8");
    const line = txt.split(/\r?\n/).find((l) => l.startsWith("CLAUDE_WEB2API_KEY="));
    return line ? line.slice("CLAUDE_WEB2API_KEY=".length).trim() : "";
  } catch {
    return "";
  }
}

function readAdminToken() {
  if (process.env.CLAUDE_WEB2API_ADMIN_PASSWORD?.trim()) return process.env.CLAUDE_WEB2API_ADMIN_PASSWORD.trim();
  try {
    const envFile = path.join(os.homedir(), ".config", "claude-web2api", "api.env");
    const envTxt = fs.readFileSync(envFile, "utf8");
    const line = envTxt.split(/\r?\n/).find((l) => l.startsWith("CLAUDE_WEB2API_ADMIN_PASSWORD="));
    if (line) return line.slice("CLAUDE_WEB2API_ADMIN_PASSWORD=".length).trim();
  } catch { /* fall through */ }
  try {
    const cfgFile = path.join(os.homedir(), ".config", "claude-web2api", "config.yaml");
    const cfgTxt = fs.readFileSync(cfgFile, "utf8");
    const m = cfgTxt.match(/^\s*admin_password:\s*["']?([^"'\r\n]+)["']?/m);
    if (m) return m[1].trim();
  } catch { /* fall through */ }
  return readApiKey();
}

function authHeaders(extra = {}, mode = "admin") {
  const key = mode === "admin" ? readAdminToken() : readApiKey();
  return key ? { Authorization: `Bearer ${key}`, ...extra } : { ...extra };
}

function extractSessionKey(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  const match = text.match(/(?:^|[;\s])sessionKey=([^;\s]+)/);
  if (match) return match[1].replace(/^["']|["']$/g, "").trim();
  return text.replace(/^["']|["']$/g, "").trim();
}

function prettyClaudeLabel(modelId) {
  const clean = String(modelId || "")
    .replace(/^claude-/i, "")
    .split("-")
    .map((p) => (!p ? "" : /^\d/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .filter(Boolean)
    .join(" ");
  return `✦ Claude Web · ${clean || modelId}`;
}

async function fetchJson(url, opts = {}, timeoutMs = 15000) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text().catch(() => "");
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { ok: res.ok, status: res.status, data, text };
}

async function importSessionKey(sessionKey) {
  const res = await fetch(`${baseUrl()}/api/accounts/import`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ session_keys: sessionKey }),
    signal: AbortSignal.timeout(45000),
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    return { ok: false, error: text || `HTTP ${res.status}` };
  }
  let imported = 0;
  let failed = 0;
  let lastError = "";
  for (const chunk of text.split(/\n\n+/)) {
    const dataLine = chunk.split(/\r?\n/).find((l) => l.startsWith("data:"));
    if (!dataLine) continue;
    try {
      const ev = JSON.parse(dataLine.slice(5).trim());
      if (typeof ev.imported === "number") imported = ev.imported;
      if (typeof ev.failed === "number") failed = ev.failed;
      if (ev.error) lastError = ev.error;
    } catch {
      // Ignore partial SSE lines.
    }
  }
  if (imported === 0 && failed > 0) {
    return { ok: false, error: lastError || "Import sessionKey thất bại" };
  }
  return { ok: true, imported, failed };
}

async function findNode() {
  const nodes = await getProviderNodes({ type: "openai-compatible" }).catch(() => []);
  return nodes.find((n) => n.prefix === PREFIX || String(n.baseUrl || "").includes(":8787")) || null;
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
  const updated = models.map((modelId) => {
    const refId = `${PREFIX}/${modelId}`;
    const prev = existingById.get(refId);
    const hasThinking = /thinking/i.test(modelId);
    return {
      ...(prev || {}),
      id: refId,
      alias: prev?.alias || refId.replace(/[^a-zA-Z0-9._-]/g, "-"),
      name: prettyClaudeLabel(modelId),
      enabled: prev?.enabled ?? true,
      hidden: prev?.hidden ?? false,
      inputs: ["text", "image"],
      reasoning: hasThinking || /opus|sonnet/i.test(modelId),
      ...(hasThinking
        ? { thinking: { mode: "enabled", efforts: ["low", "medium", "high"], defaultLevel: "medium" } }
        : {}),
      contextWindow: 200000,
      maxTokens: 64000,
      defaultMaxOut: 16384,
      supportsTools: true,
    };
  });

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

function mapAccounts(rawAccounts) {
  return (Array.isArray(rawAccounts) ? rawAccounts : []).map((acc) => {
    const status = String(acc.status || "").toLowerCase();
    const ok = Boolean(acc.has_session) && status !== "expired" && status !== "invalid" && status !== "banned";
    const windows = acc.usage?.windows && typeof acc.usage.windows === "object"
      ? Object.entries(acc.usage.windows).map(([windowKey, w]) => ({
          window: windowKey,
          status: w?.status || "",
          utilization: typeof w?.utilization === "number" ? w.utilization : null,
          resetsAt: w?.resets_at || null,
        }))
      : [];
    return {
      id: acc.email || acc.org_uuid,
      label: acc.email || acc.org_uuid || "claude-account",
      plan: acc.subscription_plan || "",
      enabled: Boolean(acc.has_session),
      health: ok ? "ok" : (acc.has_session ? "dead" : "unknown"),
      status: acc.status || (ok ? "ok" : "invalid"),
      lastError: ok ? "" : (acc.status || "Phiên đăng nhập không hợp lệ"),
      modelCount: Array.isArray(acc.models) ? acc.models.length : 0,
      windows,
      usageUpdatedAt: acc.usage_updated_at || null,
    };
  });
}

async function snapshot() {
  const accRes = await fetchJson(`${baseUrl()}/api/accounts`, { headers: authHeaders() }, 5000).catch((e) => ({
    ok: false,
    status: 0,
    data: null,
    text: e?.message || "Unreachable",
  }));
  const modelsRes = await fetchJson(`${baseUrl()}/v1/models`, { headers: authHeaders() }, 5000).catch(() => ({
    ok: false,
    data: null,
  }));

  const session = getWebLoginStatus(LOGIN_KEY);
  let syncedNow = false;
  let syncError = null;
  let lastSync = null;
  if (session && session.status === "success" && session.credential && !session._cwSynced) {
    const sk = extractSessionKey(session.credential);
    if (!sk) {
      syncError = "Không tìm thấy cookie sessionKey từ claude.ai";
    } else {
      const pushed = await importSessionKey(sk);
      if (pushed.ok) {
        session._cwSynced = true;
        session.credential = undefined;
        syncedNow = true;
        lastSync = await syncAllTargets({ restartAgyByom: true }).catch(() => null);
      } else {
        syncError = pushed.error;
      }
    }
  }

  const items = mapAccounts(accRes.data?.accounts);
  const healthyCount = items.filter((i) => i.health === "ok").length;
  return {
    healthy: accRes.ok,
    baseUrl: baseUrl(),
    adminUrl: `${baseUrl()}/`,
    accounts: {
      total: items.length,
      healthy: healthyCount,
      items,
    },
    models: Array.isArray(modelsRes.data?.data) ? modelsRes.data.data.map((m) => m.id).filter(Boolean) : [],
    login: session
      ? {
          status: session.status,
          profile: session.profile || null,
          error: syncError || session.error || null,
          synced: Boolean(session._cwSynced || syncedNow),
        }
      : null,
    lastSync,
    error: accRes.ok ? null : (accRes.text || "claude-web2api unreachable"),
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
      let profile = explicit || "claude-web";
      if (!explicit && body?.newAccount) {
        profile = `claude-web-${Date.now().toString(36).slice(-4)}`;
      }
      const session = await startWebLogin(LOGIN_KEY, profile);
      session._cwSynced = false;
      return NextResponse.json({ ok: true, action, profile, ...(await snapshot()) }, { status: 202 });
    }

    if (action === "cancel-login") {
      await cancelWebLogin(LOGIN_KEY);
      return NextResponse.json({ ok: true, action, ...(await snapshot()) });
    }

    if (action === "paste-credential") {
      const sk = extractSessionKey(body?.credential);
      if (!sk) return NextResponse.json({ ok: false, error: "sessionKey rỗng" }, { status: 400 });
      const pushed = await importSessionKey(sk);
      if (!pushed.ok) {
        return NextResponse.json({ ok: false, error: pushed.error, ...(await snapshot()) }, { status: 502 });
      }
      const sync = await syncAllTargets({ restartAgyByom: true });
      return NextResponse.json({ ok: true, action, syncedModels: sync.models, agy: sync.agy, ...(await snapshot()) });
    }

    if (action === "delete-account") {
      const email = String(body?.id || body?.email || "").trim();
      if (!email) return NextResponse.json({ ok: false, error: "Thiếu email tài khoản" }, { status: 400 });
      const res = await fetchJson(
        `${baseUrl()}/api/delete`,
        { method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ email }) },
        15000
      );
      return NextResponse.json(
        { ok: res.ok, action, error: res.ok ? null : (res.data?.error || res.text), ...(await snapshot()) },
        { status: res.ok ? 200 : 502 }
      );
    }

    if (action === "refresh") {
      const email = String(body?.id || body?.email || "").trim();
      if (email) {
        await fetchJson(
          `${baseUrl()}/api/accounts/refresh`,
          { method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ email }) },
          30000
        );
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
