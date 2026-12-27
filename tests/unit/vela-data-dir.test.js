import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const pathsFile = require.resolve("../../src/mitm/paths.js");
let home;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "vela-dirs-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.stubEnv("APPDATA", home);
  vi.stubEnv("DATA_DIR", "");
  vi.resetModules();
  delete require.cache[pathsFile];
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete require.cache[pathsFile];
  fs.rmSync(home, { recursive: true, force: true });
});

describe("Vela data isolation", () => {
  it.each([true, false])("uses a consistent directory (override: %s) without touching legacy data", async (override) => {
    const legacy = path.join(home, process.platform === "win32" ? "9router" : ".9router");
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, "db.json"), "untouched");
    const dir = path.join(home, override ? "custom dir" : process.platform === "win32" ? "vela" : ".vela");
    if (override) vi.stubEnv("DATA_DIR", dir);
    const { DATA_DIR } = await import("@/lib/dataDir.js");
    const { DATA_FILE } = await import("@/lib/db/paths.js");
    const { getWritableDataDir } = await import("open-sse/utils/writableDataDir.js");
    const { writeAliasForTool } = await import("@/lib/mitmAliasCache.js");
    expect(DATA_DIR).toBe(dir);
    expect(DATA_FILE).toBe(path.join(dir, "db", "data.sqlite"));
    expect(getWritableDataDir()).toBe(dir);
    expect(require(pathsFile).MITM_DIR).toBe(path.join(dir, "mitm"));
    writeAliasForTool("sample", { a: "example" });
    expect(JSON.parse(fs.readFileSync(path.join(dir, "mitm", "aliases.json")))).toEqual({ sample: { a: "example" } });
    expect(fs.readdirSync(legacy)).toEqual(["db.json"]);
    expect(fs.readFileSync(path.join(legacy, "db.json"), "utf8")).toBe("untouched");
  });
});
