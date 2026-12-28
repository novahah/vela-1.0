import { describe, expect, it, vi } from "vitest";
import { getCompatibleModelList, testCompatibleModel } from "@/app/(dashboard)/dashboard/providers/[id]/compatibleModels.js";
import { getModelInfo } from "@/sse/services/model.js";

const getProviderNodes = vi.hoisted(() => vi.fn());
vi.mock("@/lib/localDb", () => ({ getProviderNodes }));

const storage = "openai-compatible-chat-demo";
const fixture = {
  providerStorageAlias: storage,
  providerDisplayAlias: "cgw",
  customModels: [{ providerAlias: storage, id: "vendor/Chat" }],
  connections: [{ id: "disabled", isActive: false }, { id: "enabled" }],
};

describe("compatible model list", () => {
  it("sends exactly the displayed model path without changing the saved node or nested ID", async () => {
    const { models: [row], activeConnection } = getCompatibleModelList(fixture);
    expect(activeConnection.id).toBe("enabled");
    expect(row).toMatchObject({ id: "vendor/Chat", fullModel: `${storage}/vendor/Chat`, publicModel: "cgw/vendor/Chat", source: "custom" });
    const send = vi.fn(async () => Response.json({ ok: true, status: 200, error: null }));
    await expect(testCompatibleModel(row.publicModel, send)).resolves.toEqual({ ok: true });
    expect(send).toHaveBeenCalledWith("/api/models/test", expect.objectContaining({
      method: "POST", body: JSON.stringify({ model: "cgw/vendor/Chat" }),
    }));
  });

  it("merges aliases saved by public prefix or node ID, retaining the original deletion key", () => {
    const modelAliases = Object.freeze({
      saved: `${storage}/sonnet`, pretty: "cw/org/a/b", duplicate: "cw/vendor/Chat",
      old: { provider: storage, model: "other" }, named: { provider: "cw", model: "opus" },
      repeated: `${storage}/org/a/b`, blank: "cw/", near: "cw2/other", wrong: "cgw/other",
      broken: { provider: "cw", model: {} }, empty: null,
    });
    const { models } = getCompatibleModelList({ ...fixture, providerDisplayAlias: "cw", modelAliases });
    expect(models.map(({ publicModel, alias }) => [publicModel, alias])).toEqual([
      ["cw/vendor/Chat", undefined], ["cw/sonnet", "saved"], ["cw/org/a/b", "pretty"],
      ["cw/other", "old"], ["cw/opus", "named"],
    ]);
    expect(models[0].source).toBe("custom");
    expect(models[2]).toMatchObject({ source: "legacyAlias", id: "org/a/b", fullModel: `${storage}/org/a/b` });
  });

  it("preserves custom prefix case and falls back to the storage ID if unconfigured", () => {
    const readPath = (providerDisplayAlias) => getCompatibleModelList({ ...fixture, providerDisplayAlias }).models[0].publicModel;
    expect(readPath(" WebLab ")).toBe("WebLab/vendor/Chat");
    expect(readPath("")).toBe(`${storage}/vendor/Chat`);
  });

  it.each(["cf", "OPENAI", "cloudflare-ai", "xmtp", "demo/foo"])(
    "falls back to the node ID when %s would route elsewhere", async (prefix) => {
      getProviderNodes.mockResolvedValue([{ id: storage, prefix }]);
      const { models, prefixConflict } = getCompatibleModelList({
        ...fixture, providerDisplayAlias: prefix,
        modelAliases: {
          own: `${storage}/nested/model`, unrelated: `${prefix}/other`,
          object: { provider: prefix, model: "other" },
        },
      });
      expect(models.map(row => row.publicModel)).toEqual([`${storage}/vendor/Chat`, `${storage}/nested/model`]);
      expect(prefixConflict).toBe(true);
      for (const row of models) {
        await expect(getModelInfo(row.publicModel)).resolves.toEqual({ provider: storage, model: row.id });
      }
    },
  );

  it.each(["cw", "cgw", "DemoWeb"])("keeps routable public prefix %s", async (prefix) => {
    getProviderNodes.mockResolvedValue([{ id: storage, prefix }]);
    const { models, prefixConflict } = getCompatibleModelList({ ...fixture, providerDisplayAlias: prefix });
    expect(models[0].publicModel).toBe(`${prefix}/vendor/Chat`);
    await expect(getModelInfo(models[0].publicModel)).resolves.toEqual({ provider: storage, model: "vendor/Chat" });
    expect(prefixConflict).toBe(false);
  });

  it.each([{ connections: [] }, { connections: [{ id: "off", isActive: false }] }])(
    "keeps models available for copying without an active connection: $connections", ({ connections }) => {
      const { models, activeConnection } = getCompatibleModelList({ ...fixture, connections });
      expect(activeConnection).toBeUndefined();
      expect(models[0].publicModel).toBe("cgw/vendor/Chat");
    },
  );
});

describe("compatible model test responses", () => {
  it.each([
    [Response.json({ ok: false, status: 429, error: "private detail" }), "HTTP 429"],
    [Response.json({ ok: true, status: 403 }), "HTTP 403"],
    [Response.json({ ok: true, status: "503" }), "không hợp lệ"],
    [Response.json({ ok: true, error: "private detail" }), "thất bại"],
    [Response.json({ ok: false, status: 504 }), "hết thời gian"],
    [Response.json({ ok: true }, { status: 404 }), "HTTP 404"],
    [new Response("not json", { status: 502 }), "HTTP 502"],
    [new Response("not json"), "không hợp lệ"],
    [Response.json({ ok: "true" }), "không hợp lệ"],
    [Response.json({ ok: false, error: { message: "private detail" } }), "thất bại"],
    [Response.json({ ok: false, error: "Provider returned no completion choices for this model" }), "không trả về"],
  ])("reports unsuccessful checks without displaying the raw response (case %#)", async (response, expected) => {
    const result = await testCompatibleModel("cw/a", async () => response);
    expect(result.ok).toBe(false);
    expect(result.error).toContain(expected);
    expect(result.error).not.toContain("private detail");
  });

  it("distinguishes a network failure from a provider error", async () => {
    const result = await testCompatibleModel("cw/a", async () => { throw new TypeError("private detail"); });
    expect(result).toEqual({ ok: false, error: "Không thể kết nối với Vela để kiểm tra mô hình." });
  });
});
