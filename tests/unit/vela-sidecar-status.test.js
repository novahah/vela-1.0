import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/providers/opencode/infinite/route.js";
import { resetOpencodeInfiniteCircuitCache } from "open-sse/services/opencodeInfinite.js";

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
