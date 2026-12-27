// src/app/(dashboard)/dashboard/cli-tools/components/cliEndpointMatch.js
import { APP_CONFIG } from "@/shared/constants/config";

const normalize = (url) => (url || "").replace(/^http:\/\/localhost(?=:|$)/, "http://127.0.0.1").replace(/\/+$/, "");

// Honor the port used to open this dashboard. A different instance may own the default port.
export function getDashboardEndpoint() {
  if (typeof window === "undefined") return `http://127.0.0.1:${APP_CONFIG.appPort}`;
  return normalize(window.location.origin);
}

export function matchKnownEndpoint(currentUrl, { tunnelPublicUrl, tailscaleUrl } = {}) {
  const url = normalize(currentUrl);
  if (!url) return false;
  return [getDashboardEndpoint(), tunnelPublicUrl, tailscaleUrl].filter(Boolean).some((candidate) => {
    const base = normalize(candidate);
    return url === base || url.startsWith(`${base}/`);
  });
}
