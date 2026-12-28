import { afterEach, describe, expect, it, vi } from "vitest";
import { releaseInfo } from "@/lib/velaReleases.js";
import { GET } from "@/app/api/version/route.js";

const stable = tag_name => ({ tag_name, draft: false, prerelease: false });
const makeRequest = headers => new Request("http://localhost/api/version", { headers });
const header = { "x-vela-check-update": "1" };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Vela GitHub release notifications", () => {
  it("reports the same package version for the gateway, CLI, dashboard and tests", async () => {
    const [{ default: app }, { default: cli }, { default: tests }, { APP_CONFIG }] = await Promise.all([
      import("../../package.json"), import("../../cli/package.json"), import("../package.json"), import("@/shared/constants/config.js"),
    ]);
    const response = await GET(makeRequest({ host: "localhost" }));
    expect([cli.version, tests.version, APP_CONFIG.version, (await response.json()).currentVersion])
      .toEqual(Array(4).fill(app.version));
  });

  it.each([
    ["1.0.3", "v1.0.4", true], ["v1.0.4", "1.0.4", false], ["1.0.4", "v1.0.3", false],
    ["1.0.1", "v1.0.3", true], ["1.0.2", "v1.0.3", true], ["1.0.3", "v1.0.3", false],
    ["1.0.1", "v1.0.2", true], ["1.0.2", "v1.0.2", false], ["1.0.2", "v1.0.1", false],
    ["v1.0.0", "v1.1.0", true], ["v2.0.0", "1.99.0", false], ["v1.0.1", "1.0.1", false],
    ["1.0.0", "v1.0.1", true], ["1.0.1", "v1.0.1", false], ["1.0.9", "1.0.10", true],
    ["1.10.0", "v1.9.20", false], ["1.0.1", "v2.0.0", true], ["1.0.1", "v1.1.0", true],
  ])("compares %s with %s numerically", (current, tag, expected) => {
    const info = releaseInfo(current, { ...stable(tag), html_url: "https://example.invalid" });
    expect(info.hasUpdate).toBe(expected);
    expect(info.releaseUrl).toBe(expected ? `https://github.com/novahah/vela-1.0/releases/tag/${tag}` : undefined);
  });

  it.each([null, {}, { ...stable("v2.0.0"), draft: true }, { ...stable("v2.0.0"), prerelease: true },
    stable("v1.0.2-beta.1"), stable("v1.0.2/path"), stable("v01.0.2"), stable(123)])("ignores unpublished or malformed releases (%#)", release => {
    expect(releaseInfo("1.0.1", release)).toEqual({ currentVersion: "1.0.1", latestVersion: null, hasUpdate: false });
  });

  it("keeps public probes, preview mode and opt-out offline; caches checks and recovers from failures", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VELA_PREVIEW", "0");
    vi.stubEnv("VELA_CHECK_UPDATES", "1");
    const local = makeRequest({ ...header, host: "localhost" });
    const fetch = vi.fn().mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(stable("v99.1.2")));
    vi.stubGlobal("fetch", fetch);
    await GET(makeRequest({ host: "localhost" }));
    await GET(makeRequest({ ...header, host: "example.invalid" }));
    vi.stubEnv("VELA_CHECK_UPDATES", "0");
    await GET(local);
    vi.stubEnv("VELA_CHECK_UPDATES", "1");
    vi.stubEnv("VELA_PREVIEW", "1");
    await GET(local);
    expect(fetch).not.toHaveBeenCalled();
    vi.stubEnv("VELA_PREVIEW", "0");
    for (const count of [1, 2]) {
      const responses = await Promise.all([GET(local), GET(local)]);
      expect(await responses[0].json()).toMatchObject({ hasUpdate: false });
      expect(fetch).toHaveBeenCalledTimes(count);
      vi.setSystemTime(Date.now() + 16 * 60_000);
    }
    expect(await (await GET(local)).json()).toMatchObject({ latestVersion: "99.1.2", hasUpdate: true });
    await GET(local);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch).toHaveBeenCalledWith("https://api.github.com/repos/novahah/vela-1.0/releases/latest", expect.objectContaining({ redirect: "error" }));
  });
});
