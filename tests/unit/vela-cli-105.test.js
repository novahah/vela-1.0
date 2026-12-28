import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseTOML } from "confbox";
import { POST as claude } from "@/app/api/cli-tools/claude-settings/route.js";
import { POST as codex } from "@/app/api/cli-tools/codex-settings/route.js";
import { POST as opencode } from "@/app/api/cli-tools/opencode-settings/route.js";
import { versionedCliBaseUrl } from "open-sse/utils/compatibleEndpoint.js";

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(os.tmpdir(), "vela-cli-test-"));
  vi.spyOn(os, "homedir").mockReturnValue(dir);
  vi.stubEnv("HOME", dir);
  vi.stubEnv("USERPROFILE", dir);
  vi.stubEnv("DATA_DIR", dir);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected connection"); }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
const root = "https://example.invalid/vela";
const req = body => ({ json: async () => body });
const settings = { baseUrl: root + "/v1/", model: "demo/fixture", apiKey: "fixture" };
const read = f => readFileSync(join(dir, f), "utf8");
describe("CLI configuration in a disposable home", () => {
  it.each(["/v1", "/v1/v1/", "/v1/responses", "/v1/chat/completions/", "/"])("has exactly one version after %s", suffix => {
    expect(versionedCliBaseUrl(root + suffix)).toBe(root + "/v1");
  });
  it("Claude Code stores a root and keeps unrelated preferences", async () => {
    mkdirSync(join(dir, ".claude"));
    writeFileSync(join(dir, ".claude/settings.json"), JSON.stringify({ env: { KEEP: "yes" } }));
    expect((await claude(req({ env: { ANTHROPIC_BASE_URL: settings.baseUrl } }))).status).toBe(200);
    expect(JSON.parse(read(".claude/settings.json")).env).toMatchObject({ KEEP: "yes", ANTHROPIC_BASE_URL: root });
  });
  it("Codex writes Responses and keeps existing agents", async () => {
    mkdirSync(join(dir, ".codex"));
    writeFileSync(join(dir, ".codex/config.toml"), '[agents.reviewer]\ndescription = "keep"\n');
    expect((await codex(req(settings))).status).toBe(200);
    expect(parseTOML(read(".codex/config.toml"))).toMatchObject({ model_provider: "vela", agents: { reviewer: { description: "keep" } },
      model_providers: { vela: { wire_api: "responses", base_url: root + "/v1" } } });
  });
  it("OpenCode uses the versioned base", async () => {
    expect((await opencode(req(settings))).status).toBe(200);
    expect(JSON.parse(read(".config/opencode/opencode.json")).provider.vela.options.baseURL).toBe(root + "/v1");
  });
  it.each([[".config/opencode", "opencode.json", opencode], [".codex", "config.toml", codex]])("does not overwrite unreadable %s config", async (folder, file, save) => {
    mkdirSync(join(dir, folder), { recursive: true });
    writeFileSync(join(dir, folder, file), "[invalid");
    expect((await save(req(settings))).status).toBe(400);
    expect(read(join(folder, file))).toBe("[invalid");
  });
});
