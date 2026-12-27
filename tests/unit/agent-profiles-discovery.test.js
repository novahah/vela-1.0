// tests/unit/agent-profiles-discovery.test.js — JavaScript / Vitest: Vela alias discovery.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Exercise the real catalog, model resolver and key filtering with in-memory inputs only.
const db = vi.hoisted(() => ({}));
vi.mock("@/lib/localDb", () => ({
  getProviderConnections: async () => db.connections,
  getProviderNodes: async () => [],
  getCustomModels: async () => db.custom,
  getCombos: async () => db.combos,
  getComboByName: async (name) => db.combos.find((c) => c.name === name),
  getModelAliases: async () => db.aliases,
}));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: async () => db.disabled }));
vi.mock("@/lib/db/repos/connectionsRepo.js", () => ({ readProviderCatalogs: async () => db.catalogs }));
vi.mock("@/lib/db/repos/combosRepo.js", () => ({ getCombos: async () => db.combos }));
vi.mock("@/lib/db/repos/apiKeysRepo.js", () => ({
  getApiKeyByKey: async () => ({ id: "fixture", access: { restricted: true, allow: db.allowed } }),
}));

const { buildModelsList, GET } = await import("@/app/api/v1/models/route.js");
const { GET: lookup } = await import("@/app/api/v1/models/[...model]/route.js");
const model = "gpt-6.3-astra";
const target = `cx/${model}`;

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  db.connections = [{ provider: "codex", isActive: true, providerSpecificData: { enabledModels: [model] } }];
  db.disabled = { opencode: ["*"], "mimo-free": ["*"] };
  db.aliases = { write: target, review: `codex/${model}` };
  db.catalogs = new Map();
  db.combos = [];
  db.custom = [];
  db.allowed = [];
});

afterEach(() => {
  const fetchMock = globalThis.fetch;
  vi.unstubAllGlobals();
  expect(fetchMock).not.toHaveBeenCalled();
});

describe("Vela LLM alias discovery", () => {
  it("lists two independent names for one target with the same limits, capabilities and thinking levels", async () => {
    const models = await buildModelsList(["llm"]);
    const concrete = models.find((row) => row.id === target);
    expect(concrete).toMatchObject({
      owned_by: "cx", capabilities: expect.any(Object), thinking_levels: expect.any(Array),
      context_length: expect.any(Number), max_completion_tokens: expect.any(Number),
    });
    expect(models).toEqual([concrete, { ...concrete, id: "write" }, { ...concrete, id: "review" }]);
  });

  it("preserves nested models on compatible nodes and supports both prefix and provider id", async () => {
    const provider = "openai-compatible-chat-local";
    const id = "org/team/model";
    db.connections = [{ provider, providerSpecificData: { prefix: "local", enabledModels: [id] } }];
    db.aliases = { editor: `local/${id}`, helper: `${provider}/${id}`, other: `cx/${id}` };
    const models = await buildModelsList(["llm"]);
    const concrete = models.find((row) => row.id === `local/${id}`);
    expect(concrete).toMatchObject({ owned_by: "local" });
    expect(models).toEqual([concrete, { ...concrete, id: "editor" }, { ...concrete, id: "helper" }]);
  });

  it("omits disabled providers and model IDs regardless of the target spelling", async () => {
    db.disabled.cx = [model];
    expect(await buildModelsList(["llm"])).toEqual([]);
    db.disabled.cx = [];
    db.disabled.codex = ["*"];
    expect(await buildModelsList(["llm"])).toEqual([]);
  });

  it("does not advertise aliases outside the enabled or saved catalog, or as other service kinds", async () => {
    const image = "gpt-image-2";
    db.connections[0].providerSpecificData.enabledModels.push(image);
    db.aliases = { ...db.aliases, stale: "cx/not-enabled", paint: `cx/${image}` };
    const bare = (rows) => rows.map(({ id }) => id).filter((id) => !id.includes("/"));
    expect(bare(await buildModelsList(["llm"]))).toEqual(["write", "review"]);
    expect(bare(await buildModelsList(["image"]))).toEqual([]);
    db.connections[0].providerSpecificData = {};
    db.catalogs.set("codex", { models: [{ id: model, contextLength: 90000, maxOutputTokens: 5000 }] });
    const saved = await buildModelsList(["llm"]);
    expect(bare(saved)).toEqual(["write", "review"]);
    expect(saved.find((row) => row.id === "review")).toMatchObject({ context_length: 90000, max_completion_tokens: 5000 });
  });

  it("gives combos precedence and skips malformed, shadowed and inactive aliases", async () => {
    db.combos = [{ name: "write", models: [target] }, { name: "review", kind: "image", models: ["cx/gpt-image-2"] }];
    db.connections.push({ provider: "openai", isActive: false });
    db.aliases = {
      ...db.aliases, "invalid/name": target, " ": target, " chat ": target, "edit[1m]": target,
      bad: null, blank: "cx/", unqualified: "write", broken: { provider: "cx", model: 42 },
      gone: "openai/gpt-5", image: target, assistant: { provider: "cx", model },
    };
    const models = await buildModelsList(["llm"]);
    expect(models.map(({ id }) => id)).toEqual(["write", target, "assistant"]);
    expect(models[0].owned_by).toBe("combo");
  });

  it("uses the same resolved key allow list for discovery and individual lookup", async () => {
    db.connections[0].providerSpecificData.enabledModels.push("second");
    db.aliases.hidden = "cx/second";
    db.allowed = [`codex/${model}`];
    const request = new Request("https://vela.test/v1/models", { headers: { "x-api-key": "fixture" } });
    const { data } = await (await GET(request)).json();
    expect(data.map(({ id }) => id)).toEqual([target, "write", "review"]);
    const getOne = (name) => lookup(request, { params: Promise.resolve({ model: [name] }) });
    expect(await (await getOne("review")).json()).toEqual(data.find((row) => row.id === "review"));
    expect((await getOne("hidden")).status).toBe(404);
    db.allowed = [];
    expect((await (await GET(request)).json()).data).toEqual([]);
  });
});
