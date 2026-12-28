// src/lib/agentProfiles.js — validation for settings and backup previews.
// Rules are literal Markdown, never filenames, URLs or templates.
const MAX_BYTES = 1024 * 1024;
const MAX_TEXT = 65_536;
const TARGETS = ["models", "aliases", "combos"];
const CONFIG_KEYS = ["enabled", "globalRules", "profiles"];
const PROFILE_KEYS = ["id", "name", "enabled", "system", "rules", ...TARGETS];

export function emptyAgentProfiles() {
  return { enabled: false, globalRules: "", profiles: [] };
}

function hasShape(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validLabel(value, limit) {
  return typeof value === "string" && value.length > 0 && value.length <= limit &&
    value === value.trim() && !/\p{Cc}/u.test(value);
}

function validText(value) {
  return typeof value === "string" && value.length <= MAX_TEXT && !value.includes("\0");
}

/** Validate the entire replacement before writing any settings. Never echo submitted text. */
export function parseAgentProfiles(value) {
  if (!hasShape(value, CONFIG_KEYS) || typeof value.enabled !== "boolean" || !Array.isArray(value.profiles)) {
    return { error: "Invalid Agent Profiles configuration" };
  }
  if (!validText(value.globalRules)) return { error: "Global rules must be text up to 65,536 characters" };
  if (value.profiles.length > 100) return { error: "At most 100 agent profiles are allowed" };

  const ids = new Set();
  const profiles = [];
  for (const profile of value.profiles) {
    if (!hasShape(profile, PROFILE_KEYS) || typeof profile.enabled !== "boolean") {
      return { error: "Invalid agent profile" };
    }
    if (!validLabel(profile.id, 128) || !validLabel(profile.name, 128)) {
      return { error: "Profile ID and name must have 1–128 characters, without surrounding spaces" };
    }
    if (ids.has(profile.id)) return { error: "Agent profile IDs must be unique" };
    ids.add(profile.id);
    if (!validText(profile.system) || !validText(profile.rules)) {
      return { error: "Profile prompt and rules must each be text up to 65,536 characters" };
    }
    const clean = { ...profile };
    for (const key of TARGETS) {
      const targets = profile[key];
      if (!Array.isArray(targets) || targets.length > 100 || targets.some(target => !validLabel(target, 512))) {
        return { error: `Provide up to 100 ${key} per profile, each 1–512 characters without surrounding spaces` };
      }
      if (key !== "models" && targets.some(target => target.includes("/"))) {
        return { error: "Alias and combo names cannot contain a slash" };
      }
      clean[key] = [...new Set(targets)];
    }
    profiles.push(clean);
  }
  // Measure UTF-8 bytes, not JavaScript code units, and include duplicates in the submitted limit.
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength > MAX_BYTES) return { error: "Agent Profiles exceed 1 MiB" };
  return { config: { ...value, profiles } };
}
