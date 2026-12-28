import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCheckGuard, startConnectionChecks } from "../../src/app/(dashboard)/dashboard/providers/[id]/connectionChecks.js";
import { POST } from "../../src/app/api/providers/[id]/test-models/route.js";

const mocks = vi.hoisted(() => ({ connection: vi.fn(), models: vi.fn(), disabled: vi.fn(), ping: vi.fn() }));
vi.mock("next/server", () => ({ NextResponse: Response }));
vi.mock("@/lib/localDb", () => ({ getProviderConnectionById: mocks.connection }));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: mocks.disabled }));
vi.mock("open-sse/config/providerModels.js", () => ({ getProviderModels: mocks.models, PROVIDER_ID_TO_ALIAS: { demo: "d" } }));
vi.mock("@/app/api/models/test/ping", () => ({ pingModelByKind: mocks.ping }));
vi.mock("@/shared/constants/providers", () => ({
  isOpenAICompatibleProvider: id => id === "custom",
  isAnthropicCompatibleProvider: () => false,
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function rows(...ids) {
  return ids.map(id => ({ id }));
}

describe("check readiness during configuration changes", () => {
  it("blocks a fresh run before the disabled model list arrives and through the mutation refresh", () => {
    const publish = vi.fn();
    const models = createCheckGuard(publish, false);
    const check = () => models.ready() && fetch("/api/models/test", { method: "POST" });
    check();
    models.setKnown(true);
    expect(models.ready()).toBe(true);
    const finish = models.beginChange();
    check();
    models.setKnown(false);
    check();
    models.setKnown(true);
    check();
    expect(fetch).not.toHaveBeenCalled();
    finish();
    expect(publish).toHaveBeenLastCalledWith(true);
    check();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps checks disabled on a failed or malformed refresh", () => {
    const publish = vi.fn();
    const models = createCheckGuard(publish);
    const finish = models.beginChange();
    models.setKnown(false);
    finish();
    expect(models.ready()).toBe(false);
    expect(publish).toHaveBeenLastCalledWith(false);
  });

  it("blocks new checks until both pending disable and delete settle", () => {
    const publish = vi.fn();
    const guard = createCheckGuard(publish);
    const start = () => guard.ready() && startConnectionChecks(rows("a"), vi.fn());
    const finishDisable = guard.beginChange();
    start();
    const finishDelete = guard.beginChange();
    finishDisable();
    start();
    expect(publish).toHaveBeenLastCalledWith(false);
    expect(fetch).not.toHaveBeenCalled();
    finishDelete();
    expect(guard.ready()).toBe(true);
    expect(publish).toHaveBeenLastCalledWith(true);
  });
});

describe("sequential connection checks", () => {
  let state;
  const publish = next => { state = next; };

  it("only queues distinct active connections, waits between calls and requires explicit success", async () => {
    fetch.mockResolvedValueOnce(Response.json({ valid: true }))
      .mockResolvedValueOnce(Response.json({ valid: true }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ valid: "false", error: "private detail" }))
      .mockRejectedValueOnce(new Error("private detail"));
    const run = startConnectionChecks([{ id: "off", isActive: false }, ...rows("a", "a", "b", "c", "d")], publish);
    expect(run.running).toBe(true);
    expect(state).toMatchObject({ currentId: "a", total: 4, results: { a: { state: "testing" }, b: { state: "queued" } } });
    await vi.advanceTimersByTimeAsync(999);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(state).toMatchObject({ currentId: null, completed: 1, passed: 1 });
    await vi.runAllTimersAsync();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["a", "b", "c", "d"].map(id => `/api/providers/${id}/test`));
    expect(run.running).toBe(false);
    expect(state).toMatchObject({ completed: 4, passed: 1, failed: 3, remaining: 0, results: { b: { error: "HTTP 503" } } });
    expect(JSON.stringify(state)).not.toContain("private detail");
  });

  it("stops in the delay, leaving only completed results", async () => {
    fetch.mockResolvedValueOnce(Response.json({ valid: true }));
    const run = startConnectionChecks(rows("a", "b"), publish);
    await vi.advanceTimersByTimeAsync(0);
    run.stop();
    await vi.runAllTimersAsync();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(state.results).toEqual({ a: { state: "success" } });
    expect(state).toMatchObject({ stopped: true, remaining: 1, completed: 1, failed: 0 });
  });

  it("cancels the final in-flight request without letting its late result replace a new run", async () => {
    const old = Promise.withResolvers();
    fetch.mockReturnValueOnce(old.promise).mockResolvedValueOnce(Response.json({ valid: false }));
    const run = startConnectionChecks(rows("a"), publish);
    run.stop();
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    expect(run.running).toBe(false);
    expect(state).toMatchObject({ currentId: null, stopped: true, completed: 0, remaining: 1, failed: 0 });
    expect(state.results).toEqual({});
    startConnectionChecks(rows("a"), publish);
    await vi.advanceTimersByTimeAsync(0);
    const fresh = state;
    old.resolve(Response.json({ valid: true }));
    await vi.runAllTimersAsync();
    expect(state).toBe(fresh);
    expect(state.failed).toBe(1);
  });

  it("skips disabled, deleted and edited entries, including one in flight", async () => {
    const [a, b, c, d, e] = rows("a", "b", "c", "d", "e");
    fetch.mockResolvedValueOnce(Response.json({ valid: true })).mockResolvedValueOnce(Response.json({ valid: true }));
    const run = startConnectionChecks([a, b, c, d, e], publish);
    run.updateConnections([{ ...a, isActive: false }, { ...b, isActive: false }, { ...d, name: "changed" }, e]);
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    await vi.runAllTimersAsync();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(state).toMatchObject({ completed: 1, skipped: 4, failed: 0, remaining: 0 });
    expect(state.results).toEqual({ e: { state: "success" } });
    run.updateConnections([{ ...e, isActive: false }]);
    expect(state.results).toEqual({});
  });

  it("will not start a queued check during a pending disable or delete", async () => {
    fetch.mockResolvedValueOnce(Response.json({ valid: true }));
    const run = startConnectionChecks(rows("a", "b", "c"), publish);
    await vi.advanceTimersByTimeAsync(500);
    run.skip(["b", "c"]);
    expect(run.running).toBe(false);
    await vi.runAllTimersAsync();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(state).toMatchObject({ completed: 1, skipped: 2, remaining: 0 });
  });

  it("does not publish on unmount or start the next request", async () => {
    fetch.mockResolvedValueOnce(Response.json({ valid: true }));
    const spy = vi.fn();
    const run = startConnectionChecks(rows("a", "b"), spy);
    run.dispose();
    await vi.runAllTimersAsync();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("provider model checks", () => {
  const post = signal => POST({ signal }, { params: { id: "fixture" } });
  beforeEach(() => {
    mocks.connection.mockResolvedValue({ provider: "demo" });
    mocks.models.mockReturnValue(rows("a", "b", "c", "d", "e", "f", "g"));
    mocks.disabled.mockResolvedValue({});
    mocks.ping.mockResolvedValue({ ok: true });
  });

  it("serializes warm-up, limits concurrent calls and preserves order on partial failures", async () => {
    let active = 0;
    let peak = 0;
    mocks.ping.mockImplementation(async model => {
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setTimeout(resolve, model === "d/b" ? 100 : 10));
      active--;
      if (model === "d/c") throw new Error("private detail");
      return { ok: true };
    });
    const request = post();
    await vi.advanceTimersByTimeAsync(9);
    expect(mocks.ping).toHaveBeenCalledTimes(1);
    await vi.runAllTimersAsync();
    const body = await (await request).json();
    expect(peak).toBe(3);
    expect(body.results.map(r => r.modelId)).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
    expect(body.results[2]).toMatchObject({ ok: false, error: "Model check failed" });
    expect(body.results.filter(r => r.ok)).toHaveLength(6);
  });

  it("filters disabled and duplicate entries across storage and display aliases while preserving kind", async () => {
    mocks.connection.mockResolvedValue({ provider: "custom", providerSpecificData: { prefix: "display" } });
    mocks.models.mockReturnValue([]);
    mocks.disabled.mockResolvedValue({ custom: ["a"], display: ["b"] });
    fetch.mockResolvedValue(Response.json({ models: [
      null, {}, { id: "  " }, ...rows("a", "b", "c", " c "), { id: "c", type: "image" },
      { id: "d", isActive: false }, { id: "e", isDisabled: true }, { name: "f" },
    ] }));
    const response = await post();
    expect(response.status).toBe(200);
    expect(mocks.ping.mock.calls.map(([id, kind]) => [id, kind])).toEqual([
      ["display/c", "llm"], ["display/c", "image"], ["display/f", "llm"],
    ]);
  });

  it.each([
    ["cw", "cw"], ["cgw", "cgw"], ["DemoWeb", "DemoWeb"],
    ["cf", "custom"], ["OPENAI", "custom"], ["demo/foo", "custom"], ["a\nb", "custom"],
  ])("routes compatible prefix %j without crossing into another provider", async (prefix, expected) => {
    mocks.connection.mockResolvedValue({ provider: "custom", providerSpecificData: { prefix } });
    mocks.models.mockReturnValue([]);
    fetch.mockResolvedValue(Response.json({ models: [{ id: "demo" }] }));
    expect((await post()).status).toBe(200);
    expect(mocks.ping).toHaveBeenCalledTimes(1);
    expect(mocks.ping.mock.calls[0][0]).toBe(`${expected}/demo`);
  });

  it("makes no requests for disabled connections or disabled providers", async () => {
    mocks.connection.mockResolvedValueOnce({ provider: "demo", isActive: false });
    expect((await post()).status).toBe(400);
    mocks.disabled.mockResolvedValue({ d: ["*"] });
    expect((await post()).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.ping).not.toHaveBeenCalled();
  });

  it("blocks overlapping checks, stops scheduling on abort and releases the lock", async () => {
    const pending = Promise.withResolvers();
    const controller = new AbortController();
    mocks.ping.mockReturnValueOnce(pending.promise);
    const first = post(controller.signal);
    await vi.advanceTimersByTimeAsync(0);
    expect((await post()).status).toBe(409);
    controller.abort();
    pending.resolve({ ok: true });
    expect((await first).status).toBe(499);
    expect(mocks.ping).toHaveBeenCalledTimes(1);
    expect((await post()).status).toBe(200);
  });
});
