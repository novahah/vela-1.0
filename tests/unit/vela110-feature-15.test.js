import { afterEach, describe, expect, it, vi } from "vitest";
import { releaseInfo } from "@/lib/velaReleases.js";

const stable = tag_name => ({ tag_name, draft: false, prerelease: false });
const advanceMinutes = n => vi.setSystemTime(Date.now() + n * 60_000);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("Vela stable release notifications", () => {
  it.each([
    ["1.1.0+linux", "v1.1.1+build.001", true],
    ["1.1.0-rc.2+linux", "v1.1.0", true],
    ["v1.1.0-rc.2", "1.0.99", false],
    ["1.1.0+local.1", "v1.1.0+build.002", false],
    ["v1.0.10+linux", "v1.1.0+build.01", true],
  ])("compares %s to %s ignoring build metadata", (current, tag, hasUpdate) => {
    const result = releaseInfo(current, { ...stable(tag), html_url: "https://example.invalid/" });
    expect(result).toMatchObject({ currentVersion: current, latestVersion: tag.replace(/^v/, ""), hasUpdate });
    expect(result.releaseUrl).toBe(hasUpdate
      ? `https://github.com/novahah/vela-1.0/releases/tag/${encodeURIComponent(tag)}` : undefined);
  });

  it.each([
    ["1.1.0-rc.01", "v1.1.0"], ["1.1.0+", "v1.1.1"], ["1.1.0", "v1.1.1-rc.1+build"],
    ["1.1.0", "v1.1.1+bad..build"], ["1.1.0", "v1.1.1+build/next"], ["1.1.0", "v1.1.1+build?next"],
    ["1.1.0", `v1.1.1+${"x".repeat(256)}`], ["1.1.0", "v1000000000.0.0"],
  ])("rejects invalid versions and pre-release targets (%s, %s)", (currentVersion, tag) => {
    expect(releaseInfo(currentVersion, stable(tag))).toEqual({ currentVersion, latestVersion: null, hasUpdate: false });
  });

  it.each([
    {}, { ...stable("v99.1.0"), draft: true }, { ...stable("v99.1.0"), prerelease: "false" },
    stable("v99.1.0-beta"), stable("v99.1.0/other"),
  ])("retries unusable HTTP 200 metadata after 15 minutes, not six hours (%#)", async body => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(body))
      .mockResolvedValueOnce(Response.json(stable("v99.1.0")));
    vi.stubGlobal("fetch", fetch);
    const { latestRelease } = await import("@/lib/velaReleases.js");
    await expect(latestRelease()).resolves.toBeNull();
    advanceMinutes(14);
    await expect(latestRelease()).resolves.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    advanceMinutes(1);
    expect(await Promise.all([latestRelease(), latestRelease()])).toEqual([stable("v99.1.0"), stable("v99.1.0")]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("coalesces pending checks across clock jumps and retries a timeout from completion", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const pending = Promise.withResolvers();
    const fetch = vi.fn().mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(Response.json(stable("v99.1.0")));
    vi.stubGlobal("fetch", fetch);
    const { latestRelease } = await import("@/lib/velaReleases.js");
    const first = latestRelease();
    advanceMinutes(7 * 60);
    const second = latestRelease();
    pending.reject(new DOMException("Timed out", "TimeoutError"));
    expect(await Promise.all([first, second])).toEqual([null, null]);
    advanceMinutes(14);
    await expect(latestRelease()).resolves.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    advanceMinutes(1);
    await expect(latestRelease()).resolves.toEqual(stable("v99.1.0"));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("starts the success TTL when the check finishes and hides cached notices on opt-out", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VELA_PREVIEW", "0");
    vi.stubEnv("VELA_CHECK_UPDATES", "1");
    const fetch = vi.fn().mockImplementationOnce(async () => {
      vi.setSystemTime(Date.now() + 2000);
      return Response.json({ ...stable("v99.1.0"), html_url: "https://example.invalid/" });
    }).mockResolvedValueOnce(new Response("not JSON"));
    vi.stubGlobal("fetch", fetch);
    const { GET } = await import("@/app/api/version/route.js");
    const local = new Request("http://localhost/api/version", { headers: { host: "localhost", "x-vela-check-update": "1" } });
    const response = await GET(local);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect((await response.json()).releaseUrl).toBe("https://github.com/novahah/vela-1.0/releases/tag/v99.1.0");
    vi.stubEnv("VELA_CHECK_UPDATES", "0");
    expect(await (await GET(local)).json()).toEqual({ currentVersion: expect.any(String), latestVersion: null, hasUpdate: false });
    vi.stubEnv("VELA_CHECK_UPDATES", "1");
    vi.setSystemTime(Date.now() + 6 * 60 * 60_000 - 1);
    expect((await (await GET(local)).json()).hasUpdate).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 1);
    expect(await (await GET(local)).json()).toEqual({ currentVersion: expect.any(String), latestVersion: null, hasUpdate: false });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
