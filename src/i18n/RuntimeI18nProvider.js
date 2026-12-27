"use client";

import { useEffect, useReducer, useRef } from "react";
import { usePathname } from "next/navigation";
import { DEFAULT_LOCALE } from "./config";
import { initRuntimeI18n, onLocaleChange, reloadTranslations } from "./runtime";

export function RuntimeI18nProvider({ children }) {
  const pathname = usePathname();
  const lastPathRef = useRef(pathname);
  // Re-render once translations land so translate() calls pick up the loaded dictionary.
  const [, rerender] = useReducer((n) => n + 1, 0);

  useEffect(() => {
    let active = true;
    document.documentElement.lang = DEFAULT_LOCALE;
    initRuntimeI18n().then(() => {
      if (active) rerender();
    }).catch(() => {});
    const unsubscribe = onLocaleChange(() => {
      if (active) rerender();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Re-process DOM when route changes (the initial scan is done by initRuntimeI18n).
  useEffect(() => {
    if (!pathname || lastPathRef.current === pathname) return;
    lastPathRef.current = pathname;

    let raf2;
    // Double RAF to ensure React has committed changes to DOM.
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        reloadTranslations();
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [pathname]);

  return <>{children}</>;
}
