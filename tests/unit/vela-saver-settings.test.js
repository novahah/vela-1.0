import { afterAll, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "vela-saver-"));
vi.stubEnv("DATA_DIR", dir);
vi.stubEnv("HOME", dir);
vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected fetch"); }));
const { PATCH } = await import("@/app/api/settings/route.js");
const { getSettings, updateSettings } = await import("@/lib/db/repos/settingsRepo.js");
const patch = body => PATCH(new Request("http://localhost/api/settings", {
  method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" },
}));

afterAll(async () => {
  (await (await import("@/lib/db/driver.js")).getAdapter()).close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

it("defaults off, accepts only boolean switches and keeps saved presets intact", async () => {
  const saved = { customPromptEnabled: true, customPromptConfig: {
    active: "A", presets: [{ name: "A", system: "old", pairs: [{ user: "one", assistant: "two" }] }],
  } };
  await updateSettings(saved);
  for (const key of ["saverDedupLines", "saverBlankLines", "saverLimitOutput"]) {
    expect((await getSettings())[key]).toBe(false);
    expect((await patch({ [key]: "true" })).status).toBe(400);
    expect((await getSettings())[key]).toBe(false);
    expect((await patch({ [key]: true })).status).toBe(200);
    expect(await getSettings()).toMatchObject({ ...saved, [key]: true });
  }
});

it("keeps Ruler opt-in and preserves unrelated settings and the last good draft on bad input", async () => {
  expect((await getSettings()).ruler).toEqual({ enabled: false, text: "" });
  const ruler = { enabled: true, text: "  # Tiếng Việt\n\nGiữ nguyên định dạng.\n" };
  expect((await patch({ ruler })).status).toBe(200);
  for (const bad of [null, [], { enabled: 1, text: "x" }, { enabled: true, text: "  " },
    { ...ruler, text: "x".repeat(65537) }, { ...ruler, text: "a\0b" }, { ...ruler, surprise: true }]) {
    expect((await patch({ ruler: bad })).status).toBe(400);
    expect((await getSettings()).ruler).toEqual(ruler);
  }
  expect((await patch({ ruler: { ...ruler, enabled: false } })).status).toBe(200);
  expect((await getSettings()).ruler).toEqual({ ...ruler, enabled: false });
});
