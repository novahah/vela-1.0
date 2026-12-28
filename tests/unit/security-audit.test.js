import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import os from "node:os";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// Source paths are repo-relative; vitest runs from tests/, so resolve from the repo root.
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

// ============================================================
// AUDIT-002 (#1962): API key masking in usage stats
// ============================================================
// Use synthetic labels only. The real repository produces both the rolling
// history and the daily summary; no key creation or configuration is needed.
vi.mock("@/lib/db/repos/apiKeysRepo.js", () => ({ getApiKeys: () => labels }));
const labels = [
  { id: "public-a", name: "Team", key: "fixture-first-0001" },
  { id: "public-b", name: "Team", key: "fixture-second-0002" },
];

describe("AUDIT-002: API key masking", () => {
  let dir, usage;
  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-usage-"));
    vi.stubEnv("DATA_DIR", dir);
    vi.stubGlobal("_dbAdapter", undefined);
    vi.stubGlobal("_recentRing", undefined);
    vi.resetModules();
    usage = await import("@/lib/db/repos/usageRepo.js");
    const inputs = [labels[0].key, labels[1].key, "short", null];
    for (const [i, apiKey] of inputs.entries()) {
      await usage.saveRequestUsage({
        apiKey, provider: "fixture", model: "embed", endpoint: "/v1/embeddings",
        tokens: { prompt_tokens: i + 1, completion_tokens: 0 }, status: "success",
      });
    }
  });

  afterAll(() => {
    globalThis._dbAdapter?.instance?.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("masks long and short labels and preserves the no-key case", async () => {
    const history = await usage.getUsageHistory();
    expect(history.map((row) => row.apiKeyMasked)).toEqual(["fixture-***0001", "fixture-***0002", "s***", null]);
  });

  it("returns usage history without raw key fields or values", async () => {
    const history = await usage.getUsageHistory();
    expect(history).toHaveLength(4);
    for (const row of history) expect(row).not.toHaveProperty("apiKey");
    for (const raw of [...labels.map((item) => item.key), "short"]) expect(JSON.stringify(history)).not.toContain(raw);
  });

  it.each(["24h", "7d"])("masks display records and separates same-name keys in %s stats", async (period) => {
    const stats = await usage.getUsageStats(period);
    // Unfiltered reports retain legacy bucket identifiers. These checks cover
    // their display values, not a claim that the legacy identifiers are masked.
    const entries = Object.values(stats.byApiKey).sort((a, b) => a.promptTokens - b.promptTokens);
    expect(entries).toMatchObject([
      { apiKeyMasked: "fixture-***0001", apiKeyKey: "fixture-***0001", keyName: "Team", promptTokens: 1 },
      { apiKeyMasked: "fixture-***0002", apiKeyKey: "fixture-***0002", keyName: "Team", promptTokens: 2 },
      { apiKeyMasked: "s***", apiKeyKey: "s***", keyName: "s***", promptTokens: 3 },
      { apiKeyMasked: null, apiKeyKey: "local-no-key", keyName: "Local (No API Key)", promptTokens: 4 },
    ]);
    for (const entry of entries) expect(entry).not.toHaveProperty("apiKey");
    for (const raw of [...labels.map((item) => item.key), "short"]) expect(JSON.stringify(entries)).not.toContain(raw);
  });

  it.each(["24h", "7d"])("uses only public IDs in filtered %s bucket names", async (period) => {
    const stats = await usage.getUsageStats(period, labels[0].id);
    expect(Object.keys(stats.byApiKey)).toEqual(["public-a|embed|fixture"]);
    expect(stats.byApiKey["public-a|embed|fixture"]).toMatchObject({
      apiKeyMasked: "fixture-***0001", apiKeyKey: "fixture-***0001", keyName: "Team",
      rawModel: "embed", provider: "fixture", requests: 1, promptTokens: 1,
    });
    expect(stats.totalRequests).toBe(1);
    for (const { key } of labels) expect(JSON.stringify(stats)).not.toContain(key);
  });
});

// ============================================================
// AUDIT-003 (#1961): Proxy URL validation
// ============================================================
describe("AUDIT-003: Proxy URL validation", () => {
  beforeEach(() => {
    for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
      "NINE_ROUTER_PROXY_MANAGED", "NINE_ROUTER_PROXY_URL", "NINE_ROUTER_NO_PROXY"]) {
      vi.stubEnv(name, undefined);
    }
  });
  afterEach(() => vi.unstubAllEnvs());

  it("source should contain validateProxyUrl function", () => {
    const source = fs.readFileSync(
      path.resolve(REPO_ROOT, "src/lib/network/outboundProxy.js"),
      "utf-8"
    );
    expect(source).toContain("function validateProxyUrl");
    expect(source).toContain("ALLOWED_PROXY_SCHEMES");
  });

  it("should accept valid http proxy URLs", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "http://proxy.example.com:8080",
    });
    // new URL().href normalizes (adds trailing slash)
    expect(process.env.HTTP_PROXY).toContain("http://proxy.example.com:8080");
    expect(process.env.HTTPS_PROXY).toContain("http://proxy.example.com:8080");
  });

  it("should accept valid https proxy URLs", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "https://proxy.example.com:443",
    });
    // new URL().href normalizes (drops default port 443, adds trailing slash)
    expect(process.env.HTTP_PROXY).toContain("https://proxy.example.com");
  });

  it("should accept valid socks5 proxy URLs", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "socks5://proxy.example.com:1080",
    });
    expect(process.env.ALL_PROXY).toBe("socks5://proxy.example.com:1080");
  });

  it("should reject URLs with shell metacharacters (newline)", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "http://proxy.example.com:8080\nmalicious",
    });
    expect(process.env.HTTP_PROXY).toBeUndefined();
  });

  it("should reject URLs with shell metacharacters (backtick)", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "http://`whoami`.example.com:8080",
    });
    expect(process.env.HTTP_PROXY).toBeUndefined();
  });

  it("should reject URLs with shell metacharacters (dollar)", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "http://$(whoami).example.com:8080",
    });
    expect(process.env.HTTP_PROXY).toBeUndefined();
  });

  it("should reject non-allowed schemes (file://)", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "file:///etc/passwd",
    });
    expect(process.env.HTTP_PROXY).toBeUndefined();
  });

  it("should reject non-allowed schemes (javascript:)", async () => {
    vi.resetModules();
    const { applyOutboundProxyEnv } = await import("../../src/lib/network/outboundProxy.js");
    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "javascript:alert(1)",
    });
    expect(process.env.HTTP_PROXY).toBeUndefined();
  });
});

// ============================================================
// AUDIT-018 (#1972): XSS escaping in OAuth callback
// ============================================================
describe("AUDIT-018: XSS escaping in OAuth callback", () => {
  it("source should contain escapeHtml function", () => {
    const source = fs.readFileSync(
      path.resolve(REPO_ROOT, "src/lib/oauth/utils/server.js"),
      "utf-8"
    );
    expect(source).toContain("function escapeHtml");
  });

  it("should escape ampersand, angle brackets, and quotes", () => {
    const source = fs.readFileSync(
      path.resolve(REPO_ROOT, "src/lib/oauth/utils/server.js"),
      "utf-8"
    );
    expect(source).toContain("&amp;");
    expect(source).toContain("&lt;");
    expect(source).toContain("&gt;");
    expect(source).toContain("&quot;");
    expect(source).toContain("&#39;");
  });

  it("should use safeMessage in rendered HTML, not raw message", () => {
    const source = fs.readFileSync(
      path.resolve(REPO_ROOT, "src/lib/oauth/utils/server.js"),
      "utf-8"
    );
    expect(source).toContain("safeMessage");
    expect(source).toContain("${safeMessage}");
    // Should NOT use raw message in HTML body
    expect(source).not.toContain("<p>${message}</p>");
  });
});

// ============================================================
// AUDIT-004 (#1963): TOCTOU race - atomic lock file
// ============================================================
describe("AUDIT-004: Atomic lock file for MITM startup", () => {
  it("manager.js should define LOCK_FILE constant", () => {
    const source = fs.readFileSync(
      path.resolve(REPO_ROOT, "src/mitm/manager.js"),
      "utf-8"
    );
    expect(source).toContain("LOCK_FILE");
    expect(source).toContain(".mitm.lock");
  });

  it("should use O_EXCL flag (wx) for atomic creation", () => {
    const source = fs.readFileSync(
      path.resolve(REPO_ROOT, "src/mitm/manager.js"),
      "utf-8"
    );
    expect(source).toContain('"wx"');
    expect(source).toContain("EEXIST");
  });

  it("should clean up lock file on all exit paths", () => {
    const source = fs.readFileSync(
      path.resolve(REPO_ROOT, "src/mitm/manager.js"),
      "utf-8"
    );
    const matches = source.match(/unlinkSync\(LOCK_FILE\)/g);
    expect(matches).not.toBeNull();
    expect(matches.length).toBeGreaterThanOrEqual(4);
  });
});

// ============================================================
// AUDIT-001 (#1965): Race condition in retry tracking
// ============================================================
describe("AUDIT-001: Synchronous restart guard", () => {
  it("mitmIsRestarting should be set before first await expression", () => {
    const source = fs.readFileSync(
      path.resolve(REPO_ROOT, "src/mitm/manager.js"),
      "utf-8"
    );

    const funcStart = source.indexOf("async function scheduleMitmRestart");
    expect(funcStart).toBeGreaterThan(-1);

    const funcBody = source.substring(funcStart, funcStart + 2000);

    const guardCheckIdx = funcBody.indexOf("if (mitmIsRestarting) return;");
    expect(guardCheckIdx).toBeGreaterThan(-1);

    const afterGuard = funcBody.substring(guardCheckIdx);

    // Strip line comments to avoid matching "await" in comment text
    const noComments = afterGuard.replace(/\/\/.*$/gm, "");

    // Find the first actual await expression
    const firstAwaitIdx = noComments.search(/\bawait\s+/);
    expect(firstAwaitIdx).toBeGreaterThan(-1);

    // Find mitmIsRestarting = true
    const setFlagIdx = noComments.indexOf("mitmIsRestarting = true");

    expect(setFlagIdx).toBeGreaterThan(-1);
    expect(firstAwaitIdx).toBeGreaterThan(-1);
    expect(setFlagIdx).toBeLessThan(firstAwaitIdx);
  });

  it("mitmIsRestarting should be reset on max-restarts early return", () => {
    const source = fs.readFileSync(
      path.resolve(REPO_ROOT, "src/mitm/manager.js"),
      "utf-8"
    );

    const funcStart = source.indexOf("async function scheduleMitmRestart");
    const funcBody = source.substring(funcStart, funcStart + 2000);

    const maxRestartsIdx = funcBody.indexOf("Max restart attempts reached");
    expect(maxRestartsIdx).toBeGreaterThan(-1);

    const afterMax = funcBody.substring(maxRestartsIdx, maxRestartsIdx + 200);
    expect(afterMax).toContain("mitmIsRestarting = false");
  });
});
