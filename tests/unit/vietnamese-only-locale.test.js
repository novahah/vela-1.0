import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import viDictionary from "../../public/i18n/literals/vi.json" with { type: "json" };
import { DEFAULT_LOCALE, LOCALES, LOCALE_NAMES, isSupportedLocale, normalizeLocale } from "../../src/i18n/config.js";
import { LOCALE_FLAGS } from "../../src/shared/constants/locales.js";
import HeaderLanguage from "../../src/shared/components/HeaderLanguage.js";
import LanguageSwitcher from "../../src/shared/components/LanguageSwitcher.js";
import { initRuntimeI18n, translate } from "../../src/i18n/runtime.js";

describe("Vietnamese-only locale contract", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", {
      body: {},
      createTreeWalker: () => ({ nextNode: () => null }),
    });
    vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
    vi.stubGlobal("MutationObserver", class { observe() {} });
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json(viDictionary))));
  });

  afterEach(() => vi.unstubAllGlobals());

  it("exposes only Vietnamese locale metadata and disables selector components", () => {
    expect(LOCALES).toEqual(["vi"]);
    expect(DEFAULT_LOCALE).toBe("vi");
    expect(LOCALE_NAMES).toEqual({ vi: "Tiếng Việt" });
    expect(LOCALE_FLAGS).toEqual({ vi: "🇻🇳" });
    expect(isSupportedLocale("vi")).toBe(true);
    expect(isSupportedLocale("en")).toBe(false);
    expect(normalizeLocale("en")).toBe("vi");
    expect(normalizeLocale("fr")).toBe("vi");
    expect(HeaderLanguage()).toBeNull();
    expect(LanguageSwitcher()).toBeNull();
  });

  it("normalizes whitespace when looking up Vietnamese translations", async () => {
    await initRuntimeI18n();
    expect(translate("  Connected  ")).toBe("  Đã kết nối  ");
    expect(translate("  Pricing\n  Rates\n  Format ")).toBe("  Định dạng đơn giá ");
    expect(translate("Create API Key")).toBe("Tạo khóa API");
    expect(translate("Close Proxy")).toBe("Đóng Proxy");
    expect(translate("Pricing Configuration")).toBe("Cấu hình giá");
  });
});
