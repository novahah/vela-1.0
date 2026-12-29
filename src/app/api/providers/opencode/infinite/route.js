// src/app/api/providers/opencode/infinite/route.js — loopback status & controls for OpenCode Infinite inside Vela Providers.
import { NextResponse } from "next/server";
import {
  opencodeInfiniteEnabled,
  opencodeInfiniteGateUrl,
  opencodeInfiniteControlUrl,
  opencodeInfiniteStatus,
  opencodeInfiniteRotate,
  opencodeInfiniteSetMode,
  opencodeInfiniteCircuitStatus,
  opencodeInfiniteResetCircuit,
  resetOpencodeInfiniteHealthCache,
} from "open-sse/services/opencodeInfinite.js";

export const dynamic = "force-dynamic";

async function snapshot() {
  resetOpencodeInfiniteHealthCache();
  const enabled = opencodeInfiniteEnabled();
  const gateUrl = opencodeInfiniteGateUrl();
  const controlUrl = opencodeInfiniteControlUrl();
  const status = await opencodeInfiniteStatus();
  const circuit = opencodeInfiniteCircuitStatus();
  const healthy = enabled && !!gateUrl && status.ok === true;
  return {
    enabled,
    healthy,
    gateUrl,
    controlUrl,
    circuit,
    ready: healthy && !circuit.open,
    status: healthy
      ? {
          ok: true,
          mode: status.mode || null,
          active: status.active || null,
          ip: status.ip || null,
          proxy: status.proxy || null,
          rotating: Boolean(status.rotating),
          recovering: Boolean(status.recovering),
          blocked: Boolean(status.blocked),
          controlProtocol: Number.isSafeInteger(status.controlProtocol) && status.controlProtocol > 0
            ? status.controlProtocol
            : null,
          burned: Number(status.burned || 0),
          message: status.message || null,
          routes: status.routes || {},
        }
      : {
          ok: false,
          ...(status?.blocked === true ? { blocked: true } : {}),
          message: status?.message || "Sidecar unreachable",
        },
  };
}

export async function GET() {
  try {
    return NextResponse.json(await snapshot(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to read OpenCode Infinite status" },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    if (!opencodeInfiniteEnabled()) {
      return NextResponse.json({ ok: false, error: "OpenCode Infinite disabled" }, { status: 409 });
    }
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || "").trim();

    // Allow manual IP rotation even while a burned-IP cooldown is open, and clear
    // the cooldown once the sidecar confirms a successful rotation.
    if (action === "rotate") {
      const result = await opencodeInfiniteRotate("dashboard", request.signal, { attempts: 1 });
      if (result?.ok !== false) opencodeInfiniteResetCircuit();
      return NextResponse.json({
        ok: result?.ok !== false,
        action,
        result,
        ...(await snapshot()),
      }, { status: result?.ok === false ? 502 : 200 });
    }

    const current = opencodeInfiniteCircuitStatus();
    if (current.open) {
      return NextResponse.json({ ok: false, error: "OpenCode Infinite đang chờ hết hạn mức.", circuit: current },
        { status: 429, headers: { "Retry-After": String(Math.ceil(current.cooldownRemainingMs / 1000)) } });
    }

    if (action === "reset-circuit") {
      const circuit = opencodeInfiniteResetCircuit();
      return NextResponse.json({ ok: true, action, circuit, ...(await snapshot()) });
    }

    if (action === "mode") {
      const mode = String(body?.mode || "").trim().toUpperCase();
      const result = await opencodeInfiniteSetMode(mode, request.signal);
      return NextResponse.json({
        ok: result?.ok !== false,
        action,
        result,
        ...(await snapshot()),
      }, { status: result?.ok === false ? 400 : 200 });
    }

    return NextResponse.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error?.message || "OpenCode Infinite action failed" },
      { status: 500 }
    );
  }
}
