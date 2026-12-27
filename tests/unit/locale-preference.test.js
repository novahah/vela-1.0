import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCALE_COOKIE } from "../../src/i18n/config.js";
import { getPreferredLocale, savePreferredLocale } from "../../src/i18n/preference.js";
import { getCurrentLocale, initRuntimeI18n, translate } from "../../src/i18n/runtime.js";

describe("dashboard locale preference", () => {
  beforeEach(() => {
    const values = new Map();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
      },
    });
    vi.stubGlobal("document", {
      cookie: "",
      body: {},
      createTreeWalker: () => ({ nextNode: () => null }),
    });
    vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
    vi.stubGlobal("MutationObserver", class { observe() {} });
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => vi.unstubAllGlobals());

  it.each(["zh-CN", "en", "ko", "%ZZ", "vi"])("keeps Vietnamese despite a previous preference %s", async locale => {
    document.cookie = `${LOCALE_COOKIE}=${locale}`;
    window.localStorage.setItem(LOCALE_COOKIE, locale);
    expect(getPreferredLocale()).toBe("vi");
    await savePreferredLocale(locale);
    expect(getPreferredLocale()).toBe("vi");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not need storage", () => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
    expect(getPreferredLocale()).toBe("vi");
  });

  it("loads Vietnamese for the first dashboard visit", async () => {
    fetch.mockResolvedValueOnce(Response.json({ Settings: "Cài đặt" }));
    await initRuntimeI18n();
    expect(getCurrentLocale()).toBe("vi");
    expect(translate("Settings")).toBe("Cài đặt");
  });
});
