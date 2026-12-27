// src/app/api/skills/browser/route.js — Next.js / local dashboard diagnostics only.
import browser from "../../../../../cli/src/cli/commands/browser.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ version: await browser.browserVersion() }, { headers: { "Cache-Control": "no-store" } });
}

let running;
export async function POST(request) {
  if (request.headers.get("x-vela-skill") !== "1") return Response.json({ error: "forbidden" }, { status: 403 });
  try {
    running ??= browser.testBrowser().finally(() => { running = null; });
    await running;
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "browser" }, { status: 503 });
  }
}
