// The routing layer, not the browser helper's intent header, enforces local dashboard access.
import { afterAll, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ NextResponse: { next: () => new Response(null), json: Response.json } }));
vi.mock("@/lib/localDb", () => ({ getSettings: async () => ({ requireLogin: true }) }));
vi.mock("@/lib/auth/dashboardSession", () => ({ verifyDashboardAuthToken: async value => value === "test-session" }));
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: vi.fn() }));
const { proxy } = await import("@/dashboardGuard.js");

function dashboard(ip, session, viaProxy = false) {
  const headers = new Headers({ "x-vela-skill": "1", "x-9r-real-ip": ip, "x-9r-peer-token": "test-peer" });
  if (viaProxy) headers.set("x-9r-via-proxy", "1");
  return proxy({
    nextUrl: new URL("http://localhost/api/skills/auto"), headers,
    cookies: { get: () => ({ value: session }) },
  });
}

afterAll(() => vi.unstubAllEnvs());

it("requires an authenticated local session for the Auto Skill dashboard", async () => {
  vi.stubEnv("NINEROUTER_PEER_TOKEN", "test-peer");
  expect((await dashboard("127.0.0.1")).status).toBe(403);
  expect((await dashboard("127.0.0.1", "test-session")).status).toBe(200);
  expect((await dashboard("192.0.2.1", "test-session")).status).toBe(403);
  expect((await dashboard("127.0.0.1", "test-session", true)).status).toBe(403);
});
