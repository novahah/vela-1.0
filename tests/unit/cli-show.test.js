// `vela show` — reads each tool's local vela config; offline, key always masked.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const show = require("../../cli/src/cli/commands/show.js");
const tools = require("../../cli/src/cli/commands/toolSettings.js");

const KEY = "sk-show-test-key-123456789";
const baseUrl = "http://gw.test:20128/v1";
const config = { baseUrl, apiKey: KEY };
const fixtures = {
  claude: [{ env: { ANTHROPIC_BASE_URL: baseUrl, ANTHROPIC_AUTH_TOKEN: KEY,
    ANTHROPIC_DEFAULT_OPUS_MODEL: "srv/opus", ANTHROPIC_DEFAULT_SONNET_MODEL: "srv/sonnet" } }],
  codex: [`model = "srv/main"
model_provider = "vela"
[model_providers.vela]
base_url = "${baseUrl}"
http_headers = { Authorization = "Bearer ${KEY}" }`],
  opencode: [{ provider: { vela: { options: { baseURL: baseUrl, apiKey: KEY }, models: { "srv/main": {} } } }, model: "vela/srv/main" }],
  droid: [{ customModels: [{ ...config, id: "custom:Vela-0", model: "srv/main" }] }],
  crush: [{ providers: { vela: { base_url: baseUrl, api_key: KEY, models: [{ id: "srv/main" }] } } }],
  kilo: [{ "openai-compatible": { ...config, model: "srv/main" } }],
  cline: [{ openAiBaseUrl: baseUrl, openAiModelId: "srv/main" }, { openAiApiKey: KEY }],
  pi: [{ providers: { vela: { ...config, models: [{ id: "srv/main" }] } } }],
  omp: [{ providers: { vela: { ...config, discovery: { type: "proxy" } } } }],
};

function writeFixture(id) {
  const paths = tools.TOOLS.find((t) => t.id === id).paths();
  paths.forEach((file, index) => {
    const data = fixtures[id][index];
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data));
  });
}

describe("vela show", () => {
  let home;
  let out;
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "vela-show-"));
    vi.spyOn(os, "homedir").mockReturnValue(home);
    vi.stubEnv("XDG_CONFIG_HOME", "");
    out = [];
    vi.spyOn(console, "log").mockImplementation((...a) => out.push(a.join(" ")));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it("reports every tool as not configured on an empty home", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await show.run([])).toBe(0);
    expect(out.filter((l) => l.includes("not configured for Vela"))).toHaveLength(tools.TOOLS.length);
    expect(fetchSpy).not.toHaveBeenCalled(); // offline
  });

  it("reads local Vela settings for every tool and masks keys", async () => {
    for (const t of tools.TOOLS) writeFixture(t.id);
    for (const t of tools.TOOLS) {
      const r = await show.__test__.inspect(t);
      expect(r.configured, t.id).toBe(true);
      expect(r.apiKey, t.id).toBe("sk-sho…6789");
      // omp lists every server model via discovery instead of a fixed id.
      expect(Object.values(r.models).join(" "), t.id).toContain(t.id === "omp" ? "discovery" : "srv/");
    }
    await show.run([]);
    const text = out.join("\n");
    expect(text).not.toContain(KEY); // the full key is never printed
    expect(text).toContain("sk-sho…6789");
  });

  it("claude: shows each tier and the base URL", async () => {
    writeFixture("claude");
    await show.run(["claude"]);
    const text = out.join("\n");
    expect(text).toContain("http://gw.test:20128/v1");
    expect(text).toMatch(/opus\s+srv\/opus/);
    expect(text).toMatch(/sonnet\s+srv\/sonnet/);
    expect(text).not.toMatch(/haiku/); // unset tier is not invented
  });

  it("flags codex when vela is present but not the active provider", async () => {
    const f = path.join(home, ".codex", "config.toml");
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, 'model = "gpt-6"\nmodel_provider = "openai"\n[model_providers.vela]\nbase_url = "http://gw.test/v1"\n');
    await show.run(["codex"]);
    expect(out.join("\n")).toContain("not the active provider");
  });

  it("--json is machine-readable and still masks the key", async () => {
    writeFixture("kilo");
    await show.run(["kilo", "--json"]);
    const parsed = JSON.parse(out.join("\n"));
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ id: "kilo", configured: true, apiKey: "sk-sho…6789", models: { main: "srv/main" } });
    expect(out.join("\n")).not.toContain(KEY);
  });

  it("accepts positional names, --tools and aliases; rejects unknown names", async () => {
    expect(show.__test__.parseArgs(["claude", "--tools", "codex,kilo"]).tools).toEqual(["claude", "codex", "kilo"]);
    await show.run(["claude-code"]);
    expect(out.join("\n")).toContain("Claude Code");
    await expect(show.run(["bogus"])).rejects.toThrow(/Unknown tool/);
  });

  it("a broken config is reported and exits 1, other tools still shown", async () => {
    const f = path.join(home, ".claude", "settings.json");
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, "{ not json");
    expect(await show.run(["claude", "kilo"])).toBe(1);
    expect(out.some((l) => l.startsWith("❌ Claude Code"))).toBe(true);
    expect(out.some((l) => l.includes("Kilo Code CLI"))).toBe(true);
  });
});
