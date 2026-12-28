const repository = "novahah/vela-1.0";
const endpoint = `https://api.github.com/repos/${repository}/releases/latest`;
const versionTag = /^v?(\d+\.\d+\.\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
let pending;
let expiresAt = 0;

function parseVersion(tag) {
  if (typeof tag !== "string" || tag.length > 256) return null;
  const match = versionTag.exec(tag);
  if (!match) return null;
  const core = match[1].split(".");
  if (!core.every(n => /^(?:0|[1-9]\d{0,8})$/.test(n))) return null;
  if (match[2]?.split(".").some(id => /^0\d+$/.test(id))) return null;
  return { tag, core: core.map(Number), prerelease: !!match[2] };
}

function stableVersion(release) {
  if (release?.draft !== false || release.prerelease !== false) return null;
  const version = parseVersion(release.tag_name);
  return version?.prerelease ? null : version;
}

export function releaseInfo(currentVersion, release) {
  const result = { currentVersion, latestVersion: null, hasUpdate: false };
  const latest = stableVersion(release);
  const current = parseVersion(currentVersion);
  if (!latest || !current) return result;
  result.latestVersion = latest.tag.replace(/^v/, "");
  // Build metadata never affects precedence; a stable release outranks its own RC.
  const diff = latest.core.findIndex((n, i) => n !== current.core[i]);
  if (diff === -1 ? current.prerelease : latest.core[diff] > current.core[diff]) {
    result.hasUpdate = true;
    result.releaseUrl = `https://github.com/${repository}/releases/tag/${encodeURIComponent(latest.tag)}`;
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
    const release = { tag_name, draft, prerelease };
    return stableVersion(release) ? Object.freeze(release) : null;
  } catch {
    return null; // Offline dashboards and chat must remain usable.
  }
}

// Coalesce dashboard tabs. Do not persist machine identifiers or contact a registry.
export function latestRelease() {
  if (!pending || Date.now() >= expiresAt) {
    expiresAt = Infinity; // Share in-flight checks even if the system clock jumps.
    pending = fetchRelease().then(release => {
      expiresAt = Date.now() + (release ? 6 * 60 : 15) * 60_000;
      return release;
    });
  }
  return pending;
}
