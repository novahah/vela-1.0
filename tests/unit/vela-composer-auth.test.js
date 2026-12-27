import { afterEach, expect, it, vi } from "vitest";
import { requestDraft } from "@/app/(dashboard)/dashboard/skills/composer.js";
afterEach(() => vi.unstubAllGlobals());
it("sends an optional Vela key only as a same-origin chat header", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, {status:403})));
  await expect(requestDraft({ model:"sample", prompt:"make checklist", apiKey:"fixture-only" })).rejects.toMatchObject({skillCode:"access"});
  const [endpoint, options] = fetch.mock.calls[0];
  expect(endpoint).toBe("/v1/chat/completions");
  expect(options).toMatchObject({mode:"same-origin",redirect:"error",headers:{Authorization:"Bearer fixture-only"}});
  expect(options.body).not.toContain("fixture-only");
  expect(fetch).toHaveBeenCalledTimes(1);
});
