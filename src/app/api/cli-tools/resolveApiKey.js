// Placeholder keys from this or older dashboards must not be saved to client
// configs. Use a selected key, the first active key, or no key (#4399).
import { getApiKeys } from "@/lib/db";

/**
 * @param {string|null|undefined} callerKey  Key sent by the frontend.
 * @returns {Promise<string>}
 */
export async function resolveCliApiKey(callerKey) {
  if (callerKey && callerKey.trim() && !["sk_vela", "sk_9router"].includes(callerKey.trim())) {
    return callerKey.trim();
  }
  try {
    const keys = await getApiKeys();
    const active = keys.find((k) => k.isActive);
    return active?.key || "";
  } catch {
    return "";
  }
}
