import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "vela-ruler-guard-"));
vi.stubEnv("DATA_DIR", dir);
vi.stubEnv("HOME", dir);
const { GET, PATCH } = await import("@/app/api/settings/route.js");
const { getAdapter } = await import("@/lib/db/driver.js");
const { exportSettings, updateSettings } = await import("@/lib/db/repos/settingsRepo.js");
const patch = body => PATCH(new Request("http://localhost/api/settings", {
  method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" },
}));
const empty = { enabled: false, text: "" };
const saved = { enabled: false, text: "  # Bản đã lưu\n" };
const draft = { enabled: true, text: "# Bản đang sửa\n" };

beforeEach(async () => {
  await updateSettings({ ruler: undefined, saverDedupLines: false });
});

afterAll(async () => {
  (await getAdapter()).close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

it("accepts a missing legacy Ruler as empty and never stores or returns the snapshot", async () => {
  expect(await exportSettings()).not.toHaveProperty("ruler");
  const expectedRuler = (await (await GET()).json()).ruler;
  expect(expectedRuler).toEqual(empty);
  await patch({ saverDedupLines: true });
  const response = await patch({ expectedRuler, ruler: saved });
  expect(response.status).toBe(200);
  for (const result of [await response.json(), await (await GET()).json(), await exportSettings()]) {
    expect(result).toMatchObject({ ruler: saved, saverDedupLines: true });
    expect(result).not.toHaveProperty("expectedRuler");
  }
});

it("allows exactly one of two concurrent edits based on the same snapshot", async () => {
  const edits = [saved, draft];
  const responses = await Promise.all(edits.map(ruler => patch({ expectedRuler: empty, ruler })));
  expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
  const winner = edits[responses.findIndex(response => response.ok)];
  expect((await exportSettings()).ruler).toEqual(winner);
  expect((await patch({ expectedRuler: winner, ruler: empty })).status).toBe(200);
});

it.each([
  ["toggle", { ...saved, enabled: true }],
  ["whitespace", { ...saved, text: saved.text.trim() }],
  ["text", { ...saved, text: "# Bản cũ" }],
])("rejects a stale %s after a legacy save without leaking rules or changing other settings", async (_, expectedRuler) => {
  expect((await patch({ ruler: saved })).status).toBe(200);
  const before = await exportSettings();
  const response = await patch({ expectedRuler, ruler: draft, saverDedupLines: true });
  expect(response.status).toBe(409);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = await response.json();
  expect(body).toEqual({ error: expect.any(String) });
  for (const rule of [saved, draft, expectedRuler]) expect(body.error).not.toContain(rule.text.trim());
  expect(await exportSettings()).toEqual(before);
});

it("rejects malformed or unpaired snapshots rather than silently falling back to legacy writes", async () => {
  const before = await exportSettings();
  for (const expectedRuler of [null, [], { enabled: false }, { ...saved, extra: 1 },
    { ...empty, enabled: true }, { ...saved, text: "x".repeat(65537) }]) {
    expect((await patch({ expectedRuler, ruler: draft })).status).toBe(400);
  }
  expect((await patch({ expectedRuler: empty, saverDedupLines: true })).status).toBe(400);
  expect(await exportSettings()).toEqual(before);
});

it("does not confuse malformed stored rules with missing rules", async () => {
  await updateSettings({ ruler: null });
  expect((await patch({ expectedRuler: empty, ruler: draft })).status).toBe(409);
  expect((await exportSettings()).ruler).toBeNull();
});
