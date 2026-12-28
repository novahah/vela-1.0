import { describe, expect, it, vi } from "vitest";
import { createPendingRestore } from "@/app/(dashboard)/dashboard/profile/restorePreview.js";

const backup = overrides => new Blob([JSON.stringify({
  settings: {}, providerConnections: [], providerNodes: [], proxyPools: [], apiKeys: [],
  combos: [], customModels: [], modelAliases: {}, mitmAlias: {}, pricing: {}, ...overrides,
})]);
const ruler = { enabled: true, text: "private fixture rules" };
const profiles = { enabled: false, globalRules: "private fixture notes", profiles: [{
  id: "p", name: "private name", system: "", rules: "", enabled: true, models: [], aliases: [], combos: [],
}] };

describe("Vela restore confirmation", () => {
  it("previews only counts and flags, then consumes the same validated snapshot once", async () => {
    const file = backup({
      settings: { ruler, agentProfiles: profiles },
      apiKeys: [{ id: "k", key: "fixture-only", access: { restricted: true, allow: ["test/model"] }, limit: null, expiresAt: null }],
      providerConnections: [{ id: "conn", provider: "test" }],
      providerNodes: [{ id: "node" }], proxyPools: [{ id: "pool" }],
      combos: [{ id: "combo", name: "demo", models: ["test/model"] }],
      customModels: [{ id: "model", providerAlias: "test" }],
      modelAliases: { one: "test/model", two: "test/model" },
      mitmAlias: { tool: { a: "test/model", b: "test/model" } },
      pricing: { test: { model: { input: 1 } } },
    });
    const read = vi.spyOn(file, "arrayBuffer");
    const restore = createPendingRestore();
    const summary = await restore.preview(file);
    expect(summary).toStrictEqual({
      rulerEnabled: true, profilesEnabled: false, profiles: 1, keys: 1, legacyKeys: false,
      missingKeyAccess: false, connections: 1, nodes: 1, pools: 1, combos: 1, models: 1,
      aliases: 2, mitmTools: 1, pricingProviders: 1,
    });
    expect(restore.take({ ...summary })).toBeNull();
    expect(restore.take(summary).settings).toEqual({ ruler, agentProfiles: profiles });
    expect(restore.take(summary)).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("distinguishes absent settings, disabled rules and enabled but empty profiles", async () => {
    const restore = createPendingRestore();
    const old = await restore.preview(backup({ apiKeys: [{ id: "k", key: "fixture-only" }] }));
    expect(old).toMatchObject({ rulerEnabled: null, profilesEnabled: null, profiles: 0, legacyKeys: true, missingKeyAccess: true });
    const current = await restore.preview(backup({ settings: {
      ruler: { ...ruler, enabled: false }, agentProfiles: { enabled: true, profiles: [], globalRules: "" },
    } }));
    expect(current).toMatchObject({ rulerEnabled: false, profilesEnabled: true, profiles: 0, legacyKeys: false, missingKeyAccess: false });
    expect(restore.take(old)).toBeNull();
    restore.clear();
    expect(restore.take(current)).toBeNull();
  });

  it("invalidates the previous snapshot even when the replacement is invalid", async () => {
    const restore = createPendingRestore();
    const valid = await restore.preview(backup());
    await expect(restore.preview(new Blob(["invalid-private-fixture"]))).rejects.toThrow(/^Invalid Vela backup$/);
    expect(restore.take(valid)).toBeNull();
  });

  it.each([true, false])("ignores a superseded read (valid: %s) without disturbing the latest file", async valid => {
    const restore = createPendingRestore();
    let finish;
    const slow = restore.preview({ arrayBuffer: () => new Promise(resolve => { finish = resolve; }) });
    const latest = await restore.preview(backup({ settings: { ruler } }));
    finish(await (valid ? backup() : new Blob(["invalid"])).arrayBuffer());
    expect(await slow).toBeNull();
    expect(restore.take(latest).settings.ruler).toEqual(ruler);
  });

  it("does not reopen a cancelled pending read", async () => {
    const restore = createPendingRestore();
    const reading = restore.preview(backup());
    restore.clear();
    expect(await reading).toBeNull();
    expect(restore.take(null)).toBeNull();
  });
});
