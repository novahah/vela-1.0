import { parseRuler } from "@/lib/ruler.js";
import { parseAgentProfiles } from "@/lib/agentProfiles.js";
import { validateKeyAccessInput } from "@/shared/utils/keyAccess.js";
import { validateKeyLimitInput } from "@/shared/utils/keyLimits.js";

const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const label = value => typeof value === "string" && value.trim().length > 0 && !value.includes("\0");

function check(valid, section) {
  if (!valid) throw new Error(`Invalid Vela backup: ${section}`);
}

export function customModelKey(model) {
  return [model.providerAlias, model.id, model.type || "llm"].join("|");
}

// Every Vela 1.0 export has all ten sections, even when empty. Never treat a
// missing section as permission to replace that collection with an empty one.
export function prepareConfigBackup(payload) {
  check(record(payload) && record(payload.settings), "settings");
  if (Object.hasOwn(payload.settings, "ruler")) check(parseRuler(payload.settings.ruler).config, "ruler");
  if (Object.hasOwn(payload.settings, "agentProfiles")) {
    check(parseAgentProfiles(payload.settings.agentProfiles).config, "agentProfiles");
  }
  for (const section of ["modelAliases", "mitmAlias", "pricing"]) {
    const values = payload[section];
    check(record(values), section);
    for (const [key, value] of Object.entries(values)) {
      check(label(key) && (section === "modelAliases"
        ? label(value) || (record(value) && label(value.provider) && label(value.model))
        : record(value)), section);
    }
  }
  for (const section of ["providerConnections", "providerNodes", "proxyPools", "apiKeys", "combos", "customModels"]) {
    const rows = payload[section];
    check(Array.isArray(rows), section);
    const ids = new Set();
    const uniqueField = section === "apiKeys" ? "key" : section === "combos" ? "name" : null;
    const uniqueValues = new Set();
    for (const row of rows) {
      check(record(row) && label(row.id), section);
      if (row.isActive !== undefined) check(typeof row.isActive === "boolean", section);
      if (section === "providerConnections") check(label(row.provider), section);
      if (section === "customModels") check(label(row.providerAlias) && (!row.type || label(row.type)), section);
      if (section === "combos") check(Array.isArray(row.models), section);
      if (uniqueField) {
        const value = row[uniqueField];
        check(label(value) && !uniqueValues.has(value), section);
        uniqueValues.add(value);
      }
      const id = section === "customModels" ? customModelKey(row) : row.id;
      check(!ids.has(id), section);
      ids.add(id);
    }
  }
  const apiKeys = payload.apiKeys.map(key => {
    const access = key.access === undefined ? null : validateKeyAccessInput(key.access);
    if (access) check(access.ok, "apiKeys.access");
    if (key.limit != null) check(record(key.limit) && typeof key.limit.value === "number", "apiKeys.limit");
    const limits = validateKeyLimitInput(key);
    check(limits.ok, "apiKeys.limit/expiresAt");
    return { ...key, access: access?.value, ...limits.value };
  });
  return { ...payload, apiKeys };
}

// Parse once, then submit the same validated snapshot after confirmation.
// The confirmation dialog only receives counts, never keys or instructions.
export async function readConfigBackup(file) {
  const raw = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  const payload = prepareConfigBackup(JSON.parse(raw));
  const summary = {
    connections: payload.providerConnections.length,
    profiles: payload.settings.agentProfiles?.profiles.length ?? 0,
    keys: payload.apiKeys.length,
    pools: payload.proxyPools.length,
    legacyKeys: payload.apiKeys.some(k => k.limit === undefined || k.expiresAt === undefined),
  };
  return { payload, summary };
}
