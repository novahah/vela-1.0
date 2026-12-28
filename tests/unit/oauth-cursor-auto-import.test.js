import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as fsPromises from "fs/promises";
import { createRequire } from "node:module";

// The route uses a lazy CommonJS require. Never open a real database or
// start a local CLI when testing an absent or malformed fixture.
const require = createRequire(import.meta.url);
const dbModule = require.resolve("better-sqlite3");
const originalDb = require.cache[dbModule];
vi.mock("child_process", () => ({
  execFile: vi.fn((...args) => args.at(-1)(new Error("No external programs in unit tests"))),
}));

// Mock next/server
vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body, init) => ({
      status: init?.status || 200,
      body,
      json: async () => body,
    })),
  },
}));

// Mock os
vi.mock("os", () => ({
  default: { homedir: vi.fn(() => "/mock/home") },
  homedir: vi.fn(() => "/mock/home"),
}));

// Mock fs/promises
vi.mock("fs/promises", () => ({
  access: vi.fn(),
  constants: { R_OK: 4 },
}));

// Shared mock db instance
const mockDbInstance = {
  prepare: vi.fn(),
  close: vi.fn(),
  __throwOnConstruct: false,
};

function fixtureDatabase() {
  if (mockDbInstance.__throwOnConstruct) throw new Error("SQLITE_CANTOPEN");
  return mockDbInstance;
}

function rows(entries) {
  mockDbInstance.prepare.mockReturnValue({
    get: vi.fn(key => entries.find(row => row.key === key)),
  });
}

// We need to dynamically import after mocks are registered
let GET;

describe("GET /api/oauth/cursor/auto-import", () => {
  const originalPlatform = process.platform;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockDbInstance.__throwOnConstruct = false;
    rows([]);
    require.cache[dbModule] = { loaded: true, exports: fixtureDatabase };
    // Force darwin so macOS-specific logic is exercised
    Object.defineProperty(process, "platform", { value: "darwin", writable: true });
    // Re-import to pick up fresh mocks each run
    const mod = await import("../../src/app/api/oauth/cursor/auto-import/route.js");
    GET = mod.GET;
  });

  afterEach(() => {
    Object.defineProperty(process, "platform", { value: originalPlatform, writable: true });
    if (originalDb) require.cache[dbModule] = originalDb;
    else delete require.cache[dbModule];
  });

  // ── macOS path probing ────────────────────────────────────────────────

  it("returns not-found when no macOS cursor db paths are accessible", async () => {
    vi.mocked(fsPromises.access).mockRejectedValue(new Error("ENOENT"));

    const response = await GET();

    expect(response.body.found).toBe(false);
    expect(response.body.error).toContain("Cursor database not found");
    expect(response.body.error).toContain("Library/Application Support/Cursor");
    expect(fsPromises.access).toHaveBeenCalledTimes(2);
  });

  it("offers manual entry instead of exposing internal SQLite errors", async () => {
    vi.mocked(fsPromises.access).mockResolvedValue();
    mockDbInstance.__throwOnConstruct = true;

    const response = await GET();

    expect(response.body.found).toBe(false);
    expect(response.body.windowsManual).toBe(true);
    expect(JSON.stringify(response.body)).not.toContain("SQLITE_CANTOPEN");
  });

  // ── Token extraction ──────────────────────────────────────────────────

  it("extracts tokens using exact keys", async () => {
    vi.mocked(fsPromises.access).mockResolvedValue();
    rows([
        { key: "cursorAuth/accessToken", value: "test-token" },
        { key: "storage.serviceMachineId", value: "test-machine-id" },
    ]);

    const response = await GET();

    expect(response.body.found).toBe(true);
    expect(response.body.accessToken).toBe("test-token");
    expect(response.body.machineId).toBe("test-machine-id");
    expect(mockDbInstance.close).toHaveBeenCalled();
  });

  it("unwraps JSON-encoded string values", async () => {
    vi.mocked(fsPromises.access).mockResolvedValue();
    rows([
        { key: "cursorAuth/accessToken", value: '"json-token"' },
        { key: "storage.serviceMachineId", value: '"json-machine-id"' },
    ]);

    const response = await GET();

    expect(response.body.found).toBe(true);
    expect(response.body.accessToken).toBe("json-token");
    expect(response.body.machineId).toBe("json-machine-id");
  });

  it("does not import unrelated or similarly named rows", async () => {
    vi.mocked(fsPromises.access).mockResolvedValue();
    rows([{ key: "unrelated", value: "not-for-import" }]);
    const { body } = await GET();
    expect(body).toMatchObject({ found: false, windowsManual: true });
    expect(JSON.stringify(body)).not.toContain("not-for-import");
    expect(mockDbInstance.close).toHaveBeenCalledOnce();
  });

  it("offers manual entry for an empty fixture", async () => {
    vi.mocked(fsPromises.access).mockResolvedValue();
    const { body } = await GET();
    expect(body).toMatchObject({ found: false, windowsManual: true });
    expect(body).not.toHaveProperty("accessToken");
  });

  it("reports both configured Linux locations when missing", async () => {
    Object.defineProperty(process, "platform", { value: "linux", writable: true });
    vi.mocked(fsPromises.access).mockRejectedValue(new Error("ENOENT"));
    const { body } = await GET();
    expect(body.found).toBe(false);
    expect(body.error).toContain("Cursor database not found");
    expect(fsPromises.access).toHaveBeenCalledTimes(2);
    expect(mockDbInstance.prepare).not.toHaveBeenCalled();
  });

  it("unsupported platform returns 400", async () => {
    Object.defineProperty(process, "platform", { value: "freebsd", writable: true });

    const response = await GET();

    expect(response.status).toBe(400);
    expect(response.body.error).toBe("Unsupported platform");
  });
});
