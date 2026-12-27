// dashboard/agent-profiles/editor.js — client-side settings and draft helpers.
import { v4 as uuid } from "uuid";

export const TEXT_LIMIT = 65_536;
export const TARGET_LIMIT = 100;
export const TARGET_KEYS = ["models", "aliases", "combos"];
export const TARGET_ICONS = { models: "memory", aliases: "link", combos: "layers" };

export function newProfile() {
  return {
    id: uuid(), name: "", enabled: true, system: "", rules: "",
    models: [], aliases: [], combos: [],
  };
}

export function targetCount(profile) {
  return TARGET_KEYS.reduce((sum, key) => sum + profile[key].length, 0);
}

// Exact ties only. An alias and the model it resolves to can intentionally use
// different profiles. Blank or paused profiles do not participate in routing.
export function findConflicts(profiles) {
  const first = new Map();
  const conflicts = new Map();
  for (const profile of profiles) {
    if (!profile.enabled || !(profile.system.trim() || profile.rules.trim())) continue;
    for (const kind of TARGET_KEYS) {
      for (const value of profile[kind]) {
        const key = `${kind}:${value}`;
        if (!first.has(key)) {
          first.set(key, profile.id);
          continue;
        }
        for (const id of [first.get(key), profile.id]) {
          if (!conflicts.has(id)) conflicts.set(id, new Set());
          conflicts.get(id).add(value);
        }
      }
    }
  }
  return conflicts;
}

export function moveProfile(profiles, id, offset) {
  const index = profiles.findIndex(profile => profile.id === id);
  const next = index + offset;
  if (index < 0 || next < 0 || next >= profiles.length) return profiles;
  const reordered = [...profiles];
  reordered.splice(next, 0, ...reordered.splice(index, 1));
  return reordered;
}

export function prepareSave(draft) {
  if (draft.globalRules.length > TEXT_LIMIT) return { error: "length", id: null };
  for (const { id, name, system, rules } of draft.profiles) {
    if (!name.trim()) return { error: "name", id };
    if (system.length > TEXT_LIMIT || rules.length > TEXT_LIMIT) return { error: "length", id };
  }
  const agentProfiles = {
    enabled: draft.enabled,
    globalRules: draft.globalRules,
    profiles: draft.profiles.map(profile => ({ ...profile, name: profile.name.trim() })),
  };
  if (new TextEncoder().encode(JSON.stringify(agentProfiles)).length > 1024 * 1024) {
    return { error: "size" };
  }
  return { agentProfiles };
}

// Never submit the rest of /api/settings, including unrelated prompt presets.
export async function profileSettings({ signal, agentProfiles } = {}) {
  const res = await fetch("/api/settings", {
    signal,
    cache: "no-store",
    ...(agentProfiles && {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agentProfiles }),
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    const error = new Error("Settings request failed");
    if (res.status === 400 && typeof data.error === "string") error.validation = data.error;
    throw error;
  }
  const config = data.agentProfiles;
  if (typeof config?.enabled !== "boolean" || typeof config.globalRules !== "string" ||
      !Array.isArray(config.profiles) || !config.profiles.every(p =>
        typeof p?.id === "string" && typeof p.name === "string" && typeof p.enabled === "boolean" &&
        typeof p.system === "string" && typeof p.rules === "string" &&
        TARGET_KEYS.every(k => Array.isArray(p[k]) && p[k].every(v => typeof v === "string"))
      )) throw new Error("Missing or invalid agent profiles");
  return config;
}

// Decode the selected local file only. Never interpret its Markdown or resolve
// links, and reject oversize files instead of silently truncating instructions.
export async function readMarkdown(file) {
  if (!/\.(md|markdown)$/i.test(file.name)) return { error: "type" };
  if (file.size > TEXT_LIMIT * 4) return { error: "length" };
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    if (text.includes("\0")) return { error: "encoding" };
    if (!text.trim()) return { error: "empty" };
    return text.length > TEXT_LIMIT ? { error: "length" } : { text };
  } catch {
    return { error: "encoding" };
  }
}
