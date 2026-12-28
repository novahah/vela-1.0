// Accept either the provider's API base or the full operation copied from its docs.
// Change only the path; never interpret an authority or query value as an operation.
export function compatibleEndpoint(base, operation = "") {
  const url = new URL(base.trim());
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Expected an HTTP API URL");
  const root = url.pathname.replace(/\/+$/, "").replace(/\/(?:chat\/completions|responses|messages|models)$/, "");
  url.pathname = root + (operation ? `/${operation}` : "");
  url.hash = "";
  return url.toString();
}

// Also used for dashboard previews: invalid input must not throw during render.
function cliBaseUrl(base, version) {
  const input = typeof base === "string" ? base.trim() : "";
  if (!/^https?:\/\/[^/?#\\\s]/i.test(input) || /[\r\n\t\\]/.test(input)) return "";
  let url;
  try {
    url = new URL(input);
  } catch {
    return "";
  }
  if (url.username || url.password) return "";

  let root = url.pathname.replace(/\/+$/, "");
  // Retain support for unversioned OpenAI operations pasted into versioned clients.
  if (version) root = root.replace(/\/(?:chat\/completions|responses)$/, "").replace(/\/+$/, "");

  // Only strip a complete version suffix. A proxy segment like /team/models
  // before /v1 belongs to the destination, even if the selector adds another /v1.
  const suffix = /\/v1(?:\/+(?:chat\/completions|responses|messages|models))?$/;
  while (suffix.test(root)) root = root.replace(suffix, "").replace(/\/+$/, "");
  return url.origin + root + version + url.search;
}

// Claude Code adds /v1/messages itself, unlike OpenAI SDK clients.
export function claudeCodeBaseUrl(base) {
  return cliBaseUrl(base, "");
}

// OpenCode and Codex expect the versioned base, not the operation URL.
export function versionedCliBaseUrl(base) {
  return cliBaseUrl(base, "/v1");
}
