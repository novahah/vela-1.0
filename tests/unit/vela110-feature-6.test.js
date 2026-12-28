import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, join } from "node:path";
import { parseTOML } from "confbox";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claudeCodeBaseUrl, versionedCliBaseUrl } from "open-sse/utils/compatibleEndpoint.js";
import * as claude from "@/app/api/cli-tools/claude-settings/route.js";
import * as codex from "@/app/api/cli-tools/codex-settings/route.js";
import * as opencode from "@/app/api/cli-tools/opencode-settings/route.js";

vi.mock("@/app/api/cli-tools/resolveApiKey.js", () => ({ resolveCliApiKey: async value => value || "fallback-fixture" }));

const root = "https://example.invalid/proxy";
const query = "?target=/v1/messages/&a=%2Fresponses";
const claudePath = ".claude/settings.json";
const mcpPath = ".claude.json";
const codexPath = ".codex/config.toml";
const opencodePath = ".config/opencode/opencode.json";
const request = (baseUrl = root, apiKey = "new-fixture") => ({
  url: "http://localhost/",
  json: async () => ({
    baseUrl, apiKey, model: "demo/fixture", clearActiveModel: true,
    env: { ANTHROPIC_BASE_URL: baseUrl, ANTHROPIC_AUTH_TOKEN: apiKey },
  }),
});

let dir;
const write = (file, data) => {
  mkdirSync(join(dir, dirname(file)), { recursive: true });
  writeFileSync(join(dir, file), typeof data === "string" ? data : JSON.stringify(data));
};
const read = file => readFileSync(join(dir, file), "utf8");

beforeEach(() => {
  dir = mkdtempSync(join(os.tmpdir(), "vela-cli-guard-"));
  vi.spyOn(os, "homedir").mockReturnValue(dir);
  vi.stubEnv("HOME", dir);
  vi.stubEnv("USERPROFILE", dir);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected connection"); }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

describe("CLI endpoint normalization", () => {
  it.each(["/v1/v1/messages//", "/v1//chat/completions/v1/", "/v1/responses/", "/v1/models", "///"])("normalizes %s once without touching the query", suffix => {
    const input = `  ${root}${suffix}${query}#ignored  `;
    for (const [normalize, version] of [[claudeCodeBaseUrl, ""], [versionedCliBaseUrl, "/v1"]]) {
      const base = normalize(input);
      expect(base).toBe(root + version + query);
      expect(normalize(base)).toBe(base);
    }
  });

  it.each(["models", "responses", "messages", "chat/completions"])("preserves a proxy path ending in %s before /v1", suffix => {
    const proxy = `${root}/${suffix}`;
    const input = `${proxy}/v1/responses`;
    expect(claudeCodeBaseUrl(input)).toBe(proxy);
    expect(claudeCodeBaseUrl(proxy)).toBe(proxy);
    expect(versionedCliBaseUrl(input)).toBe(`${proxy}/v1`);
    expect(versionedCliBaseUrl(`${proxy}/v1`)).toBe(`${proxy}/v1`);
  });

  it.each(["responses", "chat/completions"])("keeps support for unversioned OpenAI %s URLs", operation => {
    expect(versionedCliBaseUrl(`${root}/${operation}`)).toBe(`${root}/v1`);
  });

  it("only treats path segments as operation names", () => {
    expect(claudeCodeBaseUrl("https://v1/v1/messages")).toBe("https://v1");
    expect(versionedCliBaseUrl("http://responses")).toBe("http://responses/v1");
    expect(versionedCliBaseUrl("http://[::1]:2345/team%2Fmodels/v1")).toBe("http://[::1]:2345/team%2Fmodels/v1");
  });

  it.each(["   ", "ftp://example.invalid", "https://", "https://user@example.invalid", "//example.invalid", {}])("does not save invalid URLs: %j", async input => {
    for (const [route, path] of [[claude, claudePath], [codex, codexPath], [opencode, opencodePath]]) {
      expect((await route.POST(request(input))).status).toBe(400);
      expect(existsSync(join(dir, path))).toBe(false);
    }
  });
});

describe("unsafe settings remain byte-identical", () => {
  it.each([
    [claude, claudePath, "[invalid"], [claude, claudePath, "[]"], [claude, claudePath, '{"env":null}'],
    [codex, codexPath, "[invalid"], [codex, codexPath, "agents = [1, 2]"], [codex, codexPath, 'model_providers = "keep"'],
    [codex, codexPath, "[model_providers]\nvela = false"], [codex, codexPath, "agents = 2025-01-01"],
    [opencode, opencodePath, "[invalid"], [opencode, opencodePath, "null"], [opencode, opencodePath, '{"provider":[]}'],
    [opencode, opencodePath, '{"provider":{"vela":{"models":[]}}}'], [opencode, opencodePath, '{"agent":true}'],
  ])("refuses to apply or reset malformed data #%#", async (route, path, content) => {
    write(path, content);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    for (const mutate of [route.POST, route.PATCH, route.DELETE].filter(Boolean)) {
      const response = await mutate(request());
      expect(response.status).toBe(400);
      expect(read(path)).toBe(content);
    }
    expect(log).not.toHaveBeenCalled();
  });

  it("does not rewrite malformed UTF-8 as replacement characters", async () => {
    const malformed = Buffer.concat([Buffer.from('{"keep":"'), Buffer.from([255]), Buffer.from('"}')]);
    mkdirSync(join(dir, dirname(claudePath)));
    writeFileSync(join(dir, claudePath), malformed);
    expect((await claude.POST(request())).status).toBe(400);
    expect(readFileSync(join(dir, claudePath))).toEqual(malformed);
  });

  it.each(["[invalid", "[]", '{"mcpServers":[]}'])("validates the second Claude file before updating the first: %s", async content => {
    const original = '{ "env": { "KEEP": "yes" } }';
    write(claudePath, original);
    write(mcpPath, content);
    for (const mutate of [claude.POST, claude.DELETE]) {
      expect((await mutate(request())).status).toBe(400);
      expect(read(claudePath)).toBe(original);
      expect(read(mcpPath)).toBe(content);
    }
  });
});

describe("destination changes", () => {
  it.each(["https://other.invalid/proxy", root + "/other", root + "?tenant=2", "http://example.invalid/proxy"])("blocks preselected credentials at %s", async target => {
    for (const [route, path] of [[claude, claudePath], [codex, codexPath], [opencode, opencodePath]]) {
      expect((await route.POST(request(root, "old-fixture"))).status).toBe(200);
      const original = read(path);
      const conflict = await route.POST(request(target, "old-fixture"));
      expect(conflict.status).toBe(409);
      expect(await conflict.text()).not.toContain("old-fixture");
      expect(read(path)).toBe(original);
      expect((await route.POST(request(target))).status).toBe(200);
      expect(read(path)).not.toContain("old-fixture");
    }
  });

  it.each([
    [claude, claudePath, { env: { ANTHROPIC_BASE_URL: `${root}/models`, ANTHROPIC_AUTH_TOKEN: "old-fixture" } }],
    [codex, codexPath, `model_provider = "vela"\n[model_providers.vela]\nbase_url = "${root}/models/v1"\n[model_providers.vela.http_headers]\nAuthorization = "Bearer old-fixture"`],
    [opencode, opencodePath, { provider: { vela: { options: { baseURL: `${root}/models/v1`, apiKey: "old-fixture" } } } }],
  ])("keeps credentials scoped to an operation-like proxy path #%#", async (route, path, config) => {
    write(path, config);
    const original = read(path);
    expect((await route.POST(request(root, "old-fixture"))).status).toBe(409);
    expect(read(path)).toBe(original);
  });

  it("allows switching placeholder-only endpoints without resolving a fallback", async () => {
    for (const [route, path] of [[claude, claudePath], [codex, codexPath], [opencode, opencodePath]]) {
      expect((await route.POST(request(root, "sk_vela"))).status).toBe(200);
      expect((await route.POST(request(root + "/other", "sk_vela"))).status).toBe(200);
      expect(read(path)).not.toContain("fallback-fixture");
    }
  });

  it("protects existing Claude settings when no destination was previously explicit", async () => {
    write(claudePath, { env: { ANTHROPIC_AUTH_TOKEN: "old-fixture", KEEP: "yes" } });
    expect((await claude.POST(request(root, ""))).status).toBe(409);
    expect((await claude.POST(request(root))).status).toBe(200);
    expect((await claude.POST(request(root + "/v1/messages", ""))).status).toBe(200);
    expect(JSON.parse(read(claudePath)).env).toMatchObject({ KEEP: "yes", ANTHROPIC_AUTH_TOKEN: "new-fixture", ANTHROPIC_BASE_URL: root });
  });

  it("blocks forwarding extra headers or an implicit key on changed endpoints", async () => {
    write(claudePath, { env: { ANTHROPIC_CUSTOM_HEADERS: "X-Fixture: old-fixture" } });
    expect((await claude.POST(request())).status).toBe(409);
    write(opencodePath, { provider: { vela: { options: { baseURL: root, apiKey: "old-fixture" } } } });
    expect((await opencode.POST(request(root + "/other", ""))).status).toBe(409);
    write(opencodePath, { provider: { vela: { options: { baseURL: root, headers: { Example: "old-fixture" } } } } });
    expect((await opencode.POST(request(root + "/other"))).status).toBe(409);
  });

  it("does not move OpenCode per-model headers with the provider", async () => {
    const models = { other: { headers: { Example: "old-fixture" } } };
    write(opencodePath, { provider: { vela: { models } } });
    expect((await opencode.POST(request(root + "/other"))).status).toBe(409);
  });

  it("protects the active Codex provider while allowing equivalent URL spelling", async () => {
    write(codexPath, `model_provider = "other"\n[model_providers.other]\nbase_url = "${root}/v1"\n[model_providers.other.http_headers]\nAuthorization = "Bearer old-fixture"`);
    expect((await codex.POST(request(root + "/other", "old-fixture"))).status).toBe(409);
    expect((await codex.POST(request(root + "/v1/responses", "old-fixture"))).status).toBe(200);
    const { model_providers } = parseTOML(read(codexPath));
    expect(model_providers.vela.base_url).toBe(model_providers.other.base_url);
  });
});
