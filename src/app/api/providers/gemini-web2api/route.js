// src/app/api/providers/gemini-web2api/route.js — one-click login, auto model import, AGY sync & live quota for Gemini Web (Go).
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
const DEFAULT_BASE = "http://127.0.0.1:18083";
const LOGIN_KEY = "gemini-web";

function baseUrl() {
  const env = process.env.GW2A_URL?.trim();
  return (env || DEFAULT_BASE).replace(/\/+$/, "");
}

function readApiKey() {
  if (process.env.GW2A_API_KEY?.trim()) return process.env.GW2A_API_KEY.trim();
  try {
    const file = path.join(os.homedir(), ".config", "gemini-web2api-go", "api.env");
    const txt = fs.readFileSync(file, "utf8");
    const line = txt.split(/\r?\n/).find((l) => l.startsWith("GW2A_API_KEY="));
    return line ? line.slice("GW2A_API_KEY=".length).trim() : "";
  } catch {
    return "";
  }
}

function prettyGeminiLabel(modelId) {
  const clean = String(modelId || "")
    .replace(/^gemini-/i, "")
    .split("-")
    .map((part) => {
      if (!part) return "";
      if (/^\d/.test(part)) return part;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .filter(Boolean)
    .join(" ");
  return `✦ Gemini Web · ${clean || modelId}`;
}

async function fetchJson(url, opts = {}, timeoutMs = 15000) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text().catch(() => "");
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { ok: res.ok, status: res.status, data, text };
}

async function findGw2aNode() {
  const nodes = await getProviderNodes({ type: "openai-compatible" }).catch(() => []);
  return nodes.find((n) => n.prefix === "gw2a" || String(n.baseUrl || "").includes(":18083")) || null;
}

function agyByomBin() {
  const local = path.join(os.homedir(), ".local", "bin", "agy-byom");
  return fs.existsSync(local) ? local : "agy-byom";
}

function agyByomConfigPath() {
  return path.join(os.homedir(), ".config", "agy-byom", "config.json");
}

function syncModelsToAgyByomConfig(models) {
  const cfgPath = agyByomConfigPath();
  if (!fs.existsSync(cfgPath)) return { synced: false, reason: "agy-byom config not found" };
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  const vela = (cfg.providers || []).find((p) => p.id === "vela");
  if (!vela) return { synced: false, reason: "vela provider missing in agy-byom config" };

  // Keep non-gw2a models untouched; update/append live gw2a models from the logged-in accounts.
  const existingById = new Map(
    (vela.models || [])
      .filter((m) => String(m.id || "").startsWith("gw2a/"))
      .map((m) => [m.id, m])
  );
  const kept = (vela.models || []).filter((m) => !String(m.id || "").startsWith("gw2a/"));

  const updatedGw2a = [];
  for (const modelId of models) {
    // Skip non-chat media IDs (video/music/image/gif/canvas) from Antigravity chat picker
    if (/video|music|veo|lyria|imagen|gemini-image|gemini-gif|gemini-canvas/i.test(modelId)) continue;
    const refId = `gw2a/${modelId}`;
    const prev = existingById.get(refId);
    const isLite = /flash-lite/i.test(modelId);
    updatedGw2a.push({
      ...(prev || {}),
      id: refId,
      alias: prev?.alias || refId.replace(/[^a-zA-Z0-9._-]/g, "-"),
      name: prettyGeminiLabel(modelId),
      enabled: prev?.enabled ?? true,
      hidden: prev?.hidden ?? (refId !== "gw2a/gemini-4-neon-thinking"),
      inputs: ["text", "image"],
      reasoning: !isLite,
      thinking: {
        mode: "enabled",
        efforts: ["low", "medium", "high"],
        defaultLevel: "medium",
      },
      contextWindow: 1048576,
      maxTokens: 65536,
      defaultMaxOut: 16384,
      supportsTools: true,
    });
  }

  vela.models = [...kept, ...updatedGw2a];
  const tmpPath = `${cfgPath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(cfg, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmpPath, cfgPath);
  return { synced: true, count: updatedGw2a.length, modelIds: updatedGw2a.map((m) => m.id) };
}

async function syncAllTargets({ restartAgyByom = true } = {}) {
  const apiKey = readApiKey();
  const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  const res = await fetchJson(`${baseUrl()}/v1/models`, { headers }, 10000);
  if (!res.ok || !Array.isArray(res.data?.data)) {
    return { ok: false, models: [], error: res.data?.error?.message || res.text || `HTTP ${res.status}` };
  }
  const models = res.data.data.map((m) => m.id).filter(Boolean);

  // 1. Register models in Vela kv.customModels
  const node = await findGw2aNode();
  if (node && typeof addCustomModel === "function") {
    for (const id of models) {
      await addCustomModel({
        providerAlias: node.id,
        id,
        type: "llm",
        name: id,
      }).catch(() => {});
    }
  }

  // 2. Push chat models into agy-byom config and sync Antigravity Hub + CLI
  let agy = { synced: false };
  try {
    agy = syncModelsToAgyByomConfig(models);
    if (agy.synced) {
      await execFileAsync(agyByomBin(), ["sync-antigravity"], { timeout: 20000 });
      if (restartAgyByom) {
        await execFileAsync("systemctl", ["--user", "restart", "agy-byom.service"], { timeout: 15000 }).catch(() => {});
      }
      agy.antigravitySynced = true;
    }
  } catch (e) {
    agy.antigravitySynced = false;
    agy.error = e?.message || String(e);
  }

  return { ok: true, models, nodeId: node?.id || null, agy };
}

async function pushCookie(cookie, { label = "", authuser = 0 } = {}) {
  return fetchJson(
    `${baseUrl()}/admin/api/cookies/sync`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cookie, authuser: Number(authuser) || 0, label: String(label || "").trim() }),
    },
    15000
  );
}

async function snapshot() {
  const cookiesRes = await fetchJson(`${baseUrl()}/admin/api/cookies`, {}, 5000).catch((e) => ({
    ok: false,
    status: 0,
    data: null,
    text: e?.message || "Unreachable",
  }));
  const apiKey = readApiKey();
  const modelsRes = await fetchJson(
    `${baseUrl()}/v1/models`,
    { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} },
    5000
  ).catch(() => ({ ok: false, data: null }));

  const session = getWebLoginStatus(LOGIN_KEY);
  let syncedNow = false;
  let syncError = null;
  let lastSync = null;
  if (session && session.status === "success" && session.credential && !session._gw2aSynced) {
    const pushed = await pushCookie(session.credential, { label: session.profile || "google-login" });
    if (pushed.ok) {
      session._gw2aSynced = true;
      session.credential = undefined;
      syncedNow = true;
      lastSync = await syncAllTargets({ restartAgyByom: true }).catch(() => null);
    } else {
      syncError = pushed.data?.error || pushed.text || `Cookie sync HTTP ${pushed.status}`;
    }
  }

  const items = Array.isArray(cookiesRes.data?.items)
    ? cookiesRes.data.items.map((it) => ({
        id: it.id,
        label: it.label || it.email || `account-${it.id}`,
        enabled: it.status !== "disabled" && it.enabled !== false,
        status: it.status || it.state || (it.enabled === false ? "disabled" : "active"),
        health: it.health || "unknown",
        hasOsid: typeof it.has_osid === "boolean" ? it.has_osid : null,
        failCount: Number(it.fail_count || 0),
        lastError: it.last_error || "",
      }))
    : [];
  const healthyCount = items.filter((i) => i.enabled && i.health !== "dead" && i.hasOsid !== false).length;

  return {
    healthy: cookiesRes.ok,
    baseUrl: baseUrl(),
    adminUrl: `${baseUrl()}/admin/`,
    cookies: {
      total: Number(cookiesRes.data?.total ?? items.length),
      enabled: Number(cookiesRes.data?.enabled ?? items.filter((i) => i.enabled).length),
      healthy: healthyCount,
      items,
    },
    models: Array.isArray(modelsRes.data?.data) ? modelsRes.data.data.map((m) => m.id).filter(Boolean) : [],
    login: session
      ? {
          status: session.status,
          profile: session.profile || null,
          error: syncError || session.error || null,
          synced: Boolean(session._gw2aSynced || syncedNow),
        }
      : null,
    lastSync,
    error: cookiesRes.ok ? null : (cookiesRes.text || "gemini-web2api-go unreachable"),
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
      let profile = explicit;
      if (!profile && (body?.newAccount || body?.profile === "auto")) {
        const snap = await fetchJson(`${baseUrl()}/admin/api/cookies`, {}, 5000).catch(() => ({ ok: false, data: null }));
        const existingLabels = new Set(
          (Array.isArray(snap.data?.items) ? snap.data.items : [])
            .map((it) => String(it.label || "").trim())
            .filter(Boolean)
        );
        let n = 2;
        while (existingLabels.has(`gw2a-${n}`)) n += 1;
        profile = `gw2a-${n}`;
      }
      if (!profile) profile = "gw2a";
      const session = await startWebLogin(LOGIN_KEY, profile);
      session._gw2aSynced = false;
      return NextResponse.json({ ok: true, action, profile, ...(await snapshot()) }, { status: 202 });
    }

    if (action === "delete-cookie") {
      const id = Number(body?.id);
      if (!Number.isInteger(id) || id <= 0) {
        return NextResponse.json({ ok: false, error: "ID tài khoản không hợp lệ" }, { status: 400 });
      }
      const res = await fetchJson(`${baseUrl()}/admin/api/cookies/${id}`, { method: "DELETE" }, 15000);
      return NextResponse.json(
        {
          ok: res.ok,
          action,
          deletedId: res.ok ? id : null,
          error: res.ok ? null : (res.data?.error || res.text || `HTTP ${res.status}`),
          ...(await snapshot()),
        },
        { status: res.ok ? 200 : 502 }
      );
    }

    if (action === "cancel-login") {
      await cancelWebLogin(LOGIN_KEY);
      return NextResponse.json({ ok: true, action, ...(await snapshot()) });
    }

    if (action === "paste-cookie") {
      const cookie = String(body?.cookie || "").trim();
      if (!cookie) {
        return NextResponse.json({ ok: false, error: "Cookie rỗng" }, { status: 400 });
      }
      const pushed = await pushCookie(cookie, { label: body?.label || "manual", authuser: body?.authuser || 0 });
      if (!pushed.ok) {
        return NextResponse.json(
          { ok: false, error: pushed.data?.error || pushed.text || `HTTP ${pushed.status}`, ...(await snapshot()) },
          { status: 502 }
        );
      }
      const sync = await syncAllTargets({ restartAgyByom: true });
      return NextResponse.json({ ok: true, action, syncedModels: sync.models, agy: sync.agy, ...(await snapshot()) });
    }

    if (action === "check-all") {
      const res = await fetchJson(`${baseUrl()}/admin/api/cookies/check-all`, { method: "POST" }, 45000);
      return NextResponse.json(
        { ok: res.ok, action, result: res.data || res.text, ...(await snapshot()) },
        { status: res.ok ? 200 : 502 }
      );
    }

    if (action === "sync-models") {
      const sync = await syncAllTargets({ restartAgyByom: true });
      return NextResponse.json(
        { ok: sync.ok, action, syncedModels: sync.models, agy: sync.agy, error: sync.error || null, ...(await snapshot()) },
        { status: sync.ok ? 200 : 502 }
      );
    }

    if (action === "quota") {
      const res = await fetchJson(`${baseUrl()}/admin/api/quota`, {}, 30000);
      return NextResponse.json(
        {
          ok: res.ok,
          action,
          quota: res.ok ? res.data : null,
          error: res.ok ? null : (res.data?.error || res.text || `HTTP ${res.status}`),
          ...(await snapshot()),
        },
        { status: res.ok ? 200 : 502 }
      );
    }

    return NextResponse.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error?.message || "Action failed" }, { status: 500 });
  }
}
