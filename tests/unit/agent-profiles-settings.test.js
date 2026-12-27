// tests/unit/agent-profiles-settings.test.js — real settings route, disposable SQLite.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { emptyAgentProfiles } from "@/lib/agentProfiles.js";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "vela-profiles-"));
vi.stubEnv("DATA_DIR", temp);
vi.stubEnv("HOME", temp);
const { GET, PATCH } = await import("@/app/api/settings/route.js");
const { getSettings, updateSettings, mergeWithDefaults } = await import("@/lib/db/repos/settingsRepo.js");
const profile = {
  id: "writer", name: "Biên tập", enabled: true, system: "Use Vietnamese.",
  rules: "# Quy tắc\n\n    keep indentation\n", models: ["cx/demo"], aliases: ["edit"], combos: ["review"],
};
const config = { enabled: true, globalRules: "# Chung", profiles: [profile] };
const pairs = [{ user: "Hello", assistant: "Xin chào" }];
const presets = { active: "Base", presets: [{ name: "Base", system: "Formal", pairs }] };
const patch = body => PATCH(new Request("http://localhost/api/settings", {
  method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" },
}));

beforeAll(async () => {
  await updateSettings({ customPromptEnabled: true, customPromptConfig: presets,
    password: "fixture", oidcClientSecret: "fixture", mitmSudoEncrypted: "fixture" });
});

afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(temp, { recursive: true, force: true });
});

describe("agentProfiles settings", () => {
  it("defaults off in old databases and ignores invalid imported configurations", async () => {
    expect((await getSettings()).agentProfiles).toEqual(emptyAgentProfiles());
    const legacy = mergeWithDefaults({ customPrompt: "before", agentProfiles: { enabled: "true" } });
    expect(legacy.agentProfiles).toEqual(emptyAgentProfiles());
    expect(legacy.customPromptConfig.presets[0].system).toBe("before");
    expect(mergeWithDefaults({ samlIssuer: "existing" }).samlIssuer).toBe("existing");
  });

  it("round-trips exact Markdown, collapses duplicate targets, and keeps existing preset pairs", async () => {
    const saved = await patch({ agentProfiles: { ...config, profiles: [{ ...profile, models: ["cx/demo", "cx/demo"] }] } });
    expect(saved.status).toBe(200);
    for (const response of [saved, await GET()]) {
      const result = await response.json();
      expect(result).toMatchObject({ agentProfiles: config, customPrompt: "Formal", customPromptConfig: presets });
      expect(result.agentProfiles.profiles[0].models).toEqual(["cx/demo"]);
      expect(response.headers.get("cache-control")).toBe("no-store");
      for (const field of ["password", "mitmSudoEncrypted", "oidcClientSecret"]) expect(result).not.toHaveProperty(field);
    }
    const edited = await (await patch({ customPrompt: "Casual" })).json();
    expect(edited.agentProfiles).toEqual(config);
    expect(edited.customPromptConfig.presets[0]).toMatchObject({ system: "Casual", pairs });
  });

  it("allows unassigned drafts and preserves duplicate-target order across profiles", async () => {
    const draft = { ...profile, id: "draft", enabled: false, system: "", rules: "", aliases: [], models: [], combos: [] };
    const next = { ...config, profiles: [draft, profile, { ...profile, id: "second" }] };
    expect((await patch({ agentProfiles: next })).status).toBe(200);
    expect((await getSettings()).agentProfiles).toEqual(next);
  });

  it.each([
    ["null", null], ["partial", { enabled: true }], ["not a switch", { ...config, enabled: 1 }],
    ["missing fields", { ...config, profiles: [{ id: "only" }] }],
    ["unknown property", { ...config, file: "/not-a-file" }],
    ["duplicate IDs", { ...config, profiles: [profile, profile] }],
    ["qualified alias", { ...config, profiles: [{ ...profile, aliases: ["provider/alias"] }] }],
    ["too many", { ...config, profiles: Array(101).fill(profile) }],
    ["global length", { ...config, globalRules: "a".repeat(65_537) }],
    ["UTF-8 bytes", { ...config, profiles: Array.from({ length: 6 }, (_, i) => ({
      ...profile, id: String(i), rules: "語".repeat(65_536),
    })) }],
    ...Object.entries({ id: "", name: "  ", enabled: "yes", system: [], rules: "hidden\0text", models: [1],
      aliases: ["  editor"], combos: Array(101).fill("main"), path: "AGENTS.md" }).map(([key, bad]) =>
      [`profile ${key}`, { ...config, profiles: [{ ...profile, [key]: bad }] }]),
  ])("rejects %s atomically without echoing prompts", async (_case, bad) => {
    const before = await getSettings();
    const response = await patch({ agentProfiles: bad, customPrompt: "must not be saved" });
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain(profile.system);
    expect(await getSettings()).toEqual(before);
  });

  it("does not log malformed JSON containing private text", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const response = await PATCH(new Request("http://localhost/api/settings", {
        method: "PATCH", body: '{"agentProfiles":{"globalRules":"private',
      }));
      expect(response.status).toBe(400);
      expect(error).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });
});
