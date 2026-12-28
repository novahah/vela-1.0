import { emptyRuler, parseRuler } from "@/lib/ruler.js";

export function sameRuler(a, b) {
  return a?.enabled === b?.enabled && a?.text === b?.text;
}

export async function readRuler(signal) {
  const res = await fetch("/api/settings", { cache: "no-store", signal });
  if (!res.ok) throw new Error("Unable to load Ruler");
  const data = await res.json();
  if (!data || typeof data !== "object" || Array.isArray(data) || data.error) throw new Error("Invalid settings");
  const { config } = parseRuler(data.ruler === undefined ? emptyRuler() : data.ruler);
  if (!config) throw new Error("Invalid Ruler");
  return config;
}

export async function saveRuler(draft, saved) {
  const { config: ruler } = parseRuler(draft);
  const { config: expectedRuler } = parseRuler(saved);
  if (!ruler || !expectedRuler) throw new Error("Invalid Ruler");
  const res = await fetch("/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ruler, expectedRuler }),
  });
  if (res.status === 409) return "conflict";
  if (!res.ok || !sameRuler(parseRuler((await res.json())?.ruler).config, ruler)) {
    throw new Error("Ruler save not confirmed");
  }
  return "saved";
}

// Dashboard links navigate client-side without firing beforeunload.
export function guardRulerDraft(message) {
  function beforeUnload(event) {
    event.preventDefault();
    event.returnValue = true;
  }
  function leavePage(event) {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.("a[href]");
    if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download") ||
        link.origin !== location.origin || link.pathname === location.pathname) return;
    if (!window.confirm(message)) event.preventDefault();
  }
  window.addEventListener("beforeunload", beforeUnload);
  document.addEventListener("click", leavePage, true);
  return () => {
    window.removeEventListener("beforeunload", beforeUnload);
    document.removeEventListener("click", leavePage, true);
  };
}
