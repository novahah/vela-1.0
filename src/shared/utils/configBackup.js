import { parseRuler } from "@/lib/ruler.js";
import { parseAgentProfiles } from "@/lib/agentProfiles.js";
import { validateKeyAccessInput } from "@/shared/utils/keyAccess.js";
import { validateKeyLimitInput } from "@/shared/utils/keyLimits.js";

const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" && !value.includes("\0");
const label = value => text(value) && value.trim().length > 0;

// Older exports may omit these fields or have nulls. Reject invalid types and
// embedded NULs before SQLite can coerce or truncate a value on restore.
const TEXT_FIELDS = {
  providerConnections: ["authType", "name", "email", "createdAt", "updatedAt"],
  providerNodes: ["type", "name", "apiType", "baseUrl", "createdAt", "updatedAt"],
  proxyPools: ["name", "type", "proxyUrl", "noProxy", "testStatus", "createdAt", "updatedAt"],
  apiKeys: ["name", "note", "machineId", "createdAt", "expiresAt"],
  combos: ["kind", "createdAt", "updatedAt"],
  customModels: ["name", "transport", "upstreamModelId"],
};
const PRICE_FIELDS = new Set(["input", "output", "cached", "reasoning", "cache_creation"]);

// Paths contain only fixed field names and indices, never submitted keys or values.
function check(valid, path) {
  if (!valid) throw new Error(`Invalid Vela backup: ${path}`);
}

function checkMap(section, values) {
  check(record(values), section);
  for (const [i, [key, value]] of Object.entries(values).entries()) {
    const path = `${section}[${i}]`;
    // exportDb rebuilds these maps by assigning properties to a plain object.
    check(label(key) && key !== "__proto__", `${path}: invalid map key`);
    if (section === "modelAliases") {
      check(label(value) || (record(value) && label(value.provider) && label(value.model)), `${path}: invalid alias target`);
      continue;
    }
    check(record(value), path);
    for (const [j, [model, entry]] of Object.entries(value).entries()) {
      const target = `${path}[${j}]`;
      check(label(model), `${target}: invalid model`);
      if (section === "mitmAlias") {
        check(label(entry), `${target}: invalid mapping`);
      } else {
        check(record(entry), `${target}: expected model pricing`);
        for (const [field, price] of Object.entries(entry)) {
          check(PRICE_FIELDS.has(field), `${target}: unknown pricing field`);
          check(Number.isFinite(price) && price >= 0, `${target}.${field}: expected non-negative price`);
        }
      }
    }
  }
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
  for (const section of ["modelAliases", "mitmAlias", "pricing"]) checkMap(section, payload[section]);
  for (const [section, fields] of Object.entries(TEXT_FIELDS)) {
    const rows = payload[section];
    check(Array.isArray(rows), section);
    const ids = new Set();
    // Routing uses the first exact prefix match, including across node types.
    const uniqueField = { apiKeys: "key", combos: "name", providerNodes: "prefix" }[section];
    const uniqueValues = new Set();
    for (const [i, row] of rows.entries()) {
      const path = `${section}[${i}]`;
      check(record(row) && label(row.id), `${path}.id`);
      for (const field of fields) {
        if (row[field] != null) check(text(row[field]), `${path}.${field}: expected text`);
      }
      if (row.isActive !== undefined) check(typeof row.isActive === "boolean", `${path}.isActive`);
      if (section === "providerConnections") {
        check(label(row.provider), `${path}.provider`);
        if (row.priority != null) check(Number.isSafeInteger(row.priority), `${path}.priority: expected integer`);
        if (row.providerSpecificData != null) check(record(row.providerSpecificData), `${path}.providerSpecificData`);
      }
      if (section === "proxyPools" && row.strictProxy !== undefined) {
        check(typeof row.strictProxy === "boolean", `${path}.strictProxy`);
      }
      if (section === "customModels") {
        check(label(row.providerAlias), `${path}.providerAlias`);
        if (row.type !== undefined) check(label(row.type), `${path}.type`);
      }
      if (section === "combos") {
        check(Array.isArray(row.models), `${path}.models`);
        for (const [j, model] of row.models.entries()) check(label(model), `${path}.models[${j}]`);
      }
      if (uniqueField && (uniqueField !== "prefix" || row.prefix !== undefined)) {
        const value = row[uniqueField];
        check(label(value), `${path}.${uniqueField}`);
        check(!uniqueValues.has(value), `${path}.${uniqueField}: duplicate`);
        uniqueValues.add(value);
      }
      const id = section === "customModels" ? customModelKey(row) : row.id;
      check(!ids.has(id), `${path}: duplicate ${section === "customModels" ? "model" : "id"}`);
      ids.add(id);
    }
  }
  const apiKeys = payload.apiKeys.map((key, i) => {
    const path = `apiKeys[${i}]`;
    const access = key.access === undefined ? null : validateKeyAccessInput(key.access);
    if (access) check(access.ok, `${path}.access`);
    if (key.limit != null) check(record(key.limit) && typeof key.limit.value === "number", `${path}.limit`);
    const limits = validateKeyLimitInput(key);
    check(limits.ok, `${path}.limit/expiresAt`);
    return { ...key, access: access?.value, ...limits.value };
  });
  return { ...payload, apiKeys };
}

// Parse once, then submit the same validated snapshot after confirmation.
// The confirmation dialog only receives counts, never keys or instructions.
export async function readConfigBackup(file) {
  let parsed;
  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    parsed = JSON.parse(raw);
  } catch {
    // JSON.parse can quote part of the file, including private configuration.
    throw new Error("Invalid Vela backup: expected UTF-8 JSON");
  }
  const payload = prepareConfigBackup(parsed);
  const summary = {
    connections: payload.providerConnections.length,
    profiles: payload.settings.agentProfiles?.profiles.length ?? 0,
    keys: payload.apiKeys.length,
    pools: payload.proxyPools.length,
    legacyKeys: payload.apiKeys.some(k => k.limit === undefined || k.expiresAt === undefined),
  };
  return { payload, summary };
}
