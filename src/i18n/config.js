export const LOCALES = ["vi"];
export const DEFAULT_LOCALE = "vi";
export const LOCALE_COOKIE = "vela.locale";

export const LOCALE_NAMES = {
  vi: "Tiếng Việt",
};

export function normalizeLocale() {
  return DEFAULT_LOCALE;
}

export function isSupportedLocale(locale) {
  return locale === DEFAULT_LOCALE;
}
