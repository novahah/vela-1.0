import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import RulerPreview from "@/app/(dashboard)/dashboard/ruler/RulerPreview.jsx";
import { guardRulerDraft, readRuler, sameRuler, saveRuler } from "@/app/(dashboard)/dashboard/ruler/editor.js";

const saved = Object.freeze({ enabled: false, text: "Nội dung cũ" });
const draft = Object.freeze({ enabled: true, text: "  # Quy tắc\n\n- Kiểm thử\n" });
function stubFetch() {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
afterEach(() => vi.unstubAllGlobals());

describe("Ruler preview", () => {
  it("shows both versions as literal text, including markup, without loading links", () => {
    const fetch = stubFetch();
    const text = `${draft.text}![alt](https://example.invalid/img)\n<img src='example'><script>raw</script>`;
    const html = renderToStaticMarkup(createElement(RulerPreview, { saved, draft: { ...draft, text }, t: (_, vi) => vi }));
    expect(html).toContain("Bản đã lưu · Tắt");
    expect(html).toContain("Bản nháp · Bật");
    expect(html).toContain(saved.text);
    expect(html).toContain(`${draft.text}![alt](https://example.invalid/img)`);
    expect(html).toContain("&lt;script&gt;raw&lt;/script&gt;");
    expect(html).not.toMatch(/<(img|script|a)\b/i);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("labels an empty draft without suggesting that any instructions are active", () => {
    const html = renderToStaticMarkup(createElement(RulerPreview, { draft: { enabled: false, text: "" }, t: en => en }));
    expect(html).toContain("Draft · Off");
    expect(html).toContain("No rules yet.");
    expect(html).not.toContain("Saved rules");
  });
});

describe("Ruler settings", () => {
  it("compares the exact text and toggle, not object identity", () => {
    expect(sameRuler({ ...draft }, draft)).toBe(true);
    expect(sameRuler({ ...draft, enabled: false }, draft)).toBe(false);
    expect(sameRuler({ ...draft, text: draft.text.trim() }, draft)).toBe(false);
  });

  it("defaults only a missing Ruler, never malformed settings", async () => {
    const fetch = stubFetch().mockResolvedValueOnce(Response.json({}));
    expect(await readRuler()).toEqual({ enabled: false, text: "" });
    for (const bad of [[], null, { error: "bad" }, { ruler: null }, { ruler: { ...draft, text: "" } }]) {
      fetch.mockResolvedValueOnce(Response.json(bad));
      await expect(readRuler()).rejects.toThrow();
    }
  });

  it("requires an explicit retry against the latest version after a conflict", async () => {
    const latest = { ...saved, text: "Bản mới" };
    const fetch = stubFetch().mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ ruler: latest, unrelated: true }))
      .mockResolvedValueOnce(Response.json({ ruler: draft }));
    expect(await saveRuler(draft, saved)).toBe("conflict");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ ruler: draft, expectedRuler: saved });
    const current = await readRuler();
    expect(current).toEqual(latest);
    expect(fetch).toHaveBeenLastCalledWith("/api/settings", expect.objectContaining({ cache: "no-store" }));
    expect(await saveRuler(draft, current)).toBe("saved");
    expect(fetch).toHaveBeenLastCalledWith("/api/settings", expect.objectContaining({
      method: "PATCH", body: JSON.stringify({ ruler: draft, expectedRuler: latest }),
    }));
  });

  it("never sends invalid drafts or treats a failed or mismatched response as a save", async () => {
    const fetch = stubFetch();
    for (const text of ["  ", "x\0y", "x".repeat(65537)]) {
      await expect(saveRuler({ ...draft, text }, saved)).rejects.toThrow();
    }
    expect(fetch).not.toHaveBeenCalled();
    for (const reply of [Response.json({ ruler: draft }, { status: 400 }), Response.json({}), Response.json({ ruler: saved })]) {
      fetch.mockResolvedValueOnce(reply);
      await expect(saveRuler(draft, saved)).rejects.toThrow();
    }
  });
});

describe("Ruler leave guard", () => {
  it("intercepts same-tab navigation and unload only until the draft is clean", () => {
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal("window", Object.assign(new EventTarget(), { confirm }));
    vi.stubGlobal("location", new URL("https://example.invalid/dashboard/ruler"));
    const link = { origin: location.origin, pathname: "/dashboard/profile", hasAttribute: () => false };
    vi.stubGlobal("document", Object.assign(new EventTarget(), { closest: () => link }));
    const release = guardRulerDraft("Bỏ thay đổi?");
    const navigate = (extra = {}) => document.dispatchEvent(Object.assign(new Event("click", { cancelable: true }), extra));
    expect(navigate({ ctrlKey: true })).toBe(true);
    link.target = "_blank";
    expect(navigate()).toBe(true);
    link.target = "_self";
    expect(navigate()).toBe(false);
    expect(confirm).toHaveBeenCalledExactlyOnceWith("Bỏ thay đổi?");
    confirm.mockReturnValueOnce(true);
    expect(navigate()).toBe(true);
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    release();
    expect(navigate()).toBe(true);
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});
