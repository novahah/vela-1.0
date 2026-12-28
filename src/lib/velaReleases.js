const endpoint = "https://api.github.com/repos/novahah/vela-1.0/releases/latest";
const stableTag = /^v?((?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8}))$/;
let pending;
let expiresAt = 0;

export function releaseInfo(currentVersion, release) {
  const tag = release?.tag_name;
  const match = typeof tag === "string" && stableTag.exec(tag);
  const currentTag = typeof currentVersion === "string" && stableTag.exec(currentVersion);
  const result = { currentVersion, latestVersion: null, hasUpdate: false };
  if (!match || release.draft !== false || release.prerelease !== false || !currentTag) return result;
  result.latestVersion = match[1];
  const current = currentTag[1].split(".").map(Number);
  const latest = match[1].split(".").map(Number);
  const diff = latest.findIndex((n, i) => n !== current[i]);
  if (diff !== -1 && latest[diff] > current[diff]) {
    result.hasUpdate = true;
    result.releaseUrl = `https://github.com/novahah/vela-1.0/releases/tag/${tag}`;
  }
  return result;
}

async function fetchRelease() {
  try {
    const response = await fetch(endpoint, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Vela-Update-Check" },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const { tag_name, draft, prerelease } = await response.json();
    return { tag_name, draft, prerelease };
  } catch {
    return null; // Offline dashboards and chat must remain usable.
  }
}

// Coalesce dashboard tabs. Do not persist machine identifiers or contact a registry.
export function latestRelease() {
  if (!pending || Date.now() >= expiresAt) {
    expiresAt = Date.now() + 6 * 60 * 60 * 1000;
    pending = fetchRelease().then(release => {
      if (!release) expiresAt = Date.now() + 15 * 60 * 1000;
      return release;
    });
  }
  return pending;
}
