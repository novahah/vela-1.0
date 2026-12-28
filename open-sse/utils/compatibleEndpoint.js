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

// Claude Code adds /v1/messages itself, unlike OpenAI SDK clients.
export function claudeCodeBaseUrl(base) {
  if (!base) return "";
  return base.trim().replace(/\/+$/, "").replace(/(?:\/v1)+(?:\/messages)?$/, "");
}

// OpenCode and Codex expect the versioned base, not the operation URL.
export function versionedCliBaseUrl(base) {
  const root = (base || "").trim().replace(/\/+$/, "").replace(/\/(?:chat\/completions|responses)$/, "");
  return root ? root.replace(/(?:\/v1)+$/, "") + "/v1" : "";
}
