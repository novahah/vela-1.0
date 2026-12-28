import { afterEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ connection: null, catalogs: new Map(), aliases: {} }));
vi.mock("@/lib/db/repos/connectionsRepo.js", () => ({
  getProviderConnections: async ({ provider }) => provider === db.connection.provider ? [db.connection] : [],
  readProviderCatalogs: async () => db.catalogs,
  saveProviderCatalog: async (conn, entry) => {
    db.catalogs.set(conn.provider, structuredClone(entry));
    return true;
  },
}));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: async () => ({}) }));
vi.mock("@/lib/localDb", () => ({
  getProviderConnections: async () => [db.connection],
  getCombos: async () => [],
  getCustomModels: async () => [],
  getModelAliases: async () => db.aliases,
}));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: async () => ({ oc: ["*"] }) }));
vi.mock("@/models", () => ({ getProviderConnectionById: async () => db.connection }));

import { resolveMiniMaxModels } from "../../open-sse/services/minimaxModels.js";
import { buildModelsList } from "@/app/api/v1/models/route.js";
import { GET, POST } from "@/app/api/providers/[id]/models/route.js";

const OPENAI = "https://api.minimax.io/v1/models";
const ANTHROPIC = "https://api.minimax.io/anthropic/v1/models";
const connection = (id) => ({ id, provider: "minimax", apiKey: `fixture-${id}`, isActive: true });

async function dashboard(handler) {
  const { id } = db.connection;
  const req = new Request(`http://localhost/api/providers/${id}/models`, {
    method: handler === POST ? "POST" : "GET",
  });
  const res = await handler(req, { params: Promise.resolve({ id }) });
  expect(res.status).toBe(200);
  return res.json();
}

afterEach(() => {
  db.catalogs.clear();
  db.aliases = {};
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("MiniMax live discovery", () => {
  it("merges both authenticated catalogs, deduplicates, and preserves non-chat models", async () => {
    const fetchImpl = vi.fn(async (url) => Response.json({
      data: url === OPENAI
        ? [{ id: "MiniMax-M3.1-Flash" }, { id: "MiniMax-OpenAI-Only" }, { id: null }]
        : [{ id: "MiniMax-M3.1-Flash", display_name: "M3.1 Flash" }, { id: "MiniMax-Messages-Only" }],
    }));
    const conn = connection("merge");
    const result = await resolveMiniMaxModels(conn, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith(OPENAI, expect.objectContaining({
      headers: { Authorization: "Bearer fixture-merge" }, redirect: "error",
    }));
    expect(fetchImpl).toHaveBeenCalledWith(ANTHROPIC, expect.objectContaining({
      headers: { "x-api-key": "fixture-merge", "anthropic-version": "2023-06-01" },
    }));
    expect(result.models.filter(({ id }) => id === "MiniMax-M3.1-Flash")).toEqual([
      { id: "MiniMax-M3.1-Flash", name: "M3.1 Flash" },
    ]);
    expect(result.models.map(({ id }) => id)).toEqual(expect.arrayContaining([
      "MiniMax-OpenAI-Only", "MiniMax-Messages-Only", "speech-2.8-hd",
    ]));
    expect(JSON.stringify(result)).not.toContain(conn.apiKey);
    await resolveMiniMaxModels(conn, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("keeps the previous protocol list if only that endpoint fails on refresh", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    const conn = connection("stale");
    const first = (url) => Response.json({ data: [{ id: url === OPENAI ? "MiniMax-A" : "MiniMax-B" }] });
    await resolveMiniMaxModels(conn, first);
    now.mockReturnValue(701000);
    const result = await resolveMiniMaxModels(conn, (url) => url === OPENAI
      ? new Response(null, { status: 503 })
      : Response.json({ data: [{ id: "MiniMax-C" }] }));
    const ids = result.models.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining(["MiniMax-A", "MiniMax-C"]));
    expect(ids).not.toContain("MiniMax-B");
  });

  it("syncs both catalogs once, keeps paid defaults private, and honors enabled saved targets", async () => {
    db.connection = connection("routes");
    const fetch = vi.fn(async () => Response.json({ data: [{ id: "MiniMax-Newly-Listed" }] }));
    vi.stubGlobal("fetch", fetch);
    const synced = await dashboard(POST);
    expect(synced.syncedAt).toEqual(expect.any(Number));
    expect(synced.models.map(({ id }) => id)).toContain("MiniMax-Newly-Listed");
    expect(await dashboard(GET)).toEqual(synced);
    expect(await buildModelsList(["llm"])).toEqual([]);
    db.aliases = { latest: "minimax/MiniMax-Newly-Listed", stable: "minimax/MiniMax-M4" };
    const ids = (await buildModelsList(["llm"])).map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining(["latest", "stable"]));
    db.connection.providerSpecificData = { enabledModels: ["MiniMax-M4"] };
    const restricted = (await buildModelsList(["llm"])).map(({ id }) => id);
    expect(restricted).toContain("stable");
    expect(restricted).not.toContain("latest");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("returns static dashboard rows without persisting a failed initial sync", async () => {
    db.connection = connection("offline");
    const fetch = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    const result = await dashboard(POST);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.warning).toMatch(/no live models/i);
    expect(result.models.map(({ id }) => id)).toContain("MiniMax-M3.1-Flash");
    expect(db.catalogs.size).toBe(0);
    expect(await buildModelsList(["llm"])).toEqual([]);
  });
});
