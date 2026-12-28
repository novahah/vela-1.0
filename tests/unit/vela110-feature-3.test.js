import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenCodeExecutor } from "open-sse/executors/opencode.js";
import * as infinite from "open-sse/services/opencodeInfinite.js";
import { proxyAwareFetch } from "open-sse/utils/proxyFetch.js";

// Exercise the real BaseExecutor retry loop, but never open a connection.
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: vi.fn() }));
vi.mock("open-sse/services/opencodeTlsClient.js", () => ({ opencodeTlsFetch: vi.fn() }));

const request = (signal) => new OpenCodeExecutor().execute({ model: "fixture", body: { messages: [] }, signal });
const failure = (status, message, headers) => new Response(message, { status, headers });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(infinite, "opencodeInfiniteEnabled").mockReturnValue(true);
  vi.spyOn(infinite, "opencodeInfiniteGateUrl").mockReturnValue("http://localhost:12345");
  vi.spyOn(infinite, "opencodeInfiniteHealthy").mockResolvedValue(true);
  vi.spyOn(infinite, "opencodeInfiniteCircuitStatus").mockReturnValue({ open: false });
  vi.spyOn(infinite, "recordOpencodeInfiniteLimit").mockReturnValue({ tripped: false });
  vi.spyOn(infinite, "recordOpencodeInfiniteSuccess").mockImplementation(() => {});
  proxyAwareFetch.mockReset().mockResolvedValue(new Response("ok"));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Infinite pending cancellation", () => {
  it("does not even probe the sidecar for an already cancelled request", async () => {
    await expect(request(AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(infinite.opencodeInfiniteHealthy).not.toHaveBeenCalled();
    expect(proxyAwareFetch).not.toHaveBeenCalled();
  });

  it("stops waiting for health and ignores the late result", async () => {
    const health = Promise.withResolvers();
    infinite.opencodeInfiniteHealthy.mockReturnValueOnce(health.promise);
    const controller = new AbortController();
    const settled = request(controller.signal).catch(error => error.name);
    controller.abort("disconnected");
    await vi.advanceTimersByTimeAsync(0);
    const outcome = await Promise.race([settled, "pending"]);
    health.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(outcome).toBe("AbortError");
    expect(proxyAwareFetch).not.toHaveBeenCalled();
  });

  it("cancels a stalled 429 classification without recording a quota error", async () => {
    const cancel = vi.fn();
    proxyAwareFetch.mockResolvedValueOnce(failure(429, new ReadableStream({ cancel })));
    const controller = new AbortController();
    const settled = request(controller.signal).catch(error => error.name);
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(await Promise.race([settled, "pending"])).toBe("AbortError");
    expect(cancel).toHaveBeenCalledOnce();
    expect(infinite.recordOpencodeInfiniteLimit).not.toHaveBeenCalled();
    expect(proxyAwareFetch).toHaveBeenCalledOnce();
  });

  it("releases a late success without clearing the circuit after cancellation", async () => {
    const transport = Promise.withResolvers();
    proxyAwareFetch.mockReturnValueOnce(transport.promise);
    const controller = new AbortController();
    const settled = request(controller.signal).catch(error => error.name);
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    const outcome = await Promise.race([settled, "pending"]);
    const cancel = vi.fn();
    transport.resolve(new Response(new ReadableStream({ cancel })));
    await vi.advanceTimersByTimeAsync(0);
    expect(outcome).toBe("AbortError");
    expect(cancel).toHaveBeenCalledOnce();
    expect(infinite.recordOpencodeInfiniteSuccess).not.toHaveBeenCalled();
  });

  it("isolates cancellation from another active request on the shared executor", async () => {
    const executor = new OpenCodeExecutor();
    const controller = new AbortController();
    proxyAwareFetch.mockResolvedValueOnce(failure(503, "temporary failure"))
      .mockResolvedValueOnce(failure(429, "overloaded"));
    const cancelled = executor.execute({ model: "fixture", body: {}, signal: controller.signal }).catch(error => error.name);
    await vi.advanceTimersByTimeAsync(100);
    const live = executor.execute({ model: "fixture", body: {}, signal: new AbortController().signal });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await cancelled).toBe("AbortError");
    expect((await live).response.status).toBe(200);
    expect(proxyAwareFetch).toHaveBeenCalledTimes(3);
    expect(infinite.recordOpencodeInfiniteSuccess).toHaveBeenCalledOnce();
    expect(infinite.recordOpencodeInfiniteLimit).not.toHaveBeenCalled();
  });

  it("stops a pending base retry without a late send", async () => {
    proxyAwareFetch.mockResolvedValueOnce(failure(503, "temporary failure"));
    const controller = new AbortController();
    const settled = request(controller.signal).catch(error => error.name);
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    const outcome = await Promise.race([settled, "pending"]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(outcome).toBe("AbortError");
    expect(proxyAwareFetch).toHaveBeenCalledOnce();
    expect(infinite.recordOpencodeInfiniteSuccess).not.toHaveBeenCalled();
  });
});

describe("Infinite quota response propagation", () => {
  it.each([429, 503])("does not replay HTTP %i with Retry-After", async (status) => {
    const failureResponse = failure(status, "overloaded", { "Retry-After": "Thu, 01 Jan 2037 01:00:12 GMT" });
    proxyAwareFetch.mockResolvedValueOnce(failureResponse);
    const pending = request();
    await vi.advanceTimersByTimeAsync(10_000);
    const { response } = await pending;
    expect(proxyAwareFetch).toHaveBeenCalledOnce();
    expect(response).toBe(failureResponse);
    expect(await response.text()).toBe("overloaded");
    if (status === 429) {
      expect(infinite.recordOpencodeInfiniteLimit).toHaveBeenCalledWith(expect.any(Number), "Thu, 01 Jan 2037 01:00:12 GMT");
    } else {
      expect(infinite.recordOpencodeInfiniteLimit).not.toHaveBeenCalled();
    }
  });

  it("reports the new cooldown on the triggering quota response without replacing its body", async () => {
    const body = JSON.stringify({ error: { code: "insufficient_quota", message: "also overloaded" } });
    const original = failure(429, body, { "Content-Type": "application/json" });
    proxyAwareFetch.mockResolvedValueOnce(original);
    infinite.recordOpencodeInfiniteLimit.mockImplementation(now => ({ tripped: true, cooldownUntil: now + 7501 }));
    const pending = request();
    await vi.advanceTimersByTimeAsync(10_000);
    const { response } = await pending;
    expect(proxyAwareFetch).toHaveBeenCalledOnce();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("8");
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(original.headers.has("retry-after")).toBe(false);
    expect(await response.text()).toBe(body);
  });

  it("does not treat an explicit no-retry 429 as a transient overload", async () => {
    const failureResponse = failure(429, "overloaded", { "X-Should-Retry": "false" });
    proxyAwareFetch.mockResolvedValueOnce(failureResponse);
    const pending = request();
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await pending).response).toBe(failureResponse);
    expect(proxyAwareFetch).toHaveBeenCalledOnce();
    expect(infinite.recordOpencodeInfiniteLimit).toHaveBeenCalledOnce();
  });

  it("re-checks the circuit before a base retry and never re-counts a local response", async () => {
    proxyAwareFetch.mockRejectedValueOnce(new Error("temporary failure"));
    const pending = request();
    await vi.advanceTimersByTimeAsync(100);
    infinite.opencodeInfiniteCircuitStatus.mockReturnValue({ open: true, cooldownRemainingMs: 12000 });
    await vi.advanceTimersByTimeAsync(10_000);
    const { response } = await pending;
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("12");
    expect(proxyAwareFetch).toHaveBeenCalledOnce();
    expect(infinite.recordOpencodeInfiniteLimit).not.toHaveBeenCalled();
  });
});
