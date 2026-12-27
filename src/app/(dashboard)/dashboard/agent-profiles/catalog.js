// dashboard/agent-profiles/catalog.js — local-only picker data.
import { buildModelGroups } from "@/shared/utils/selectableModels";

async function read(url, signal) {
  const res = await fetch(url, { signal, cache: "no-store" });
  if (!res.ok) throw new Error("Catalog unavailable");
  return res.json();
}

export function aliasRows(aliases = {}) {
  return Object.entries(aliases).flatMap(([value, model]) => {
    const target = typeof model === "string" ? model
      : (model?.provider && model?.model ? `${model.provider}/${model.model}` : "");
    if (!value || value.includes("/") || !target.includes("/")) return [];
    return [{ value, detail: target }];
  });
}

// Use the dashboard's picker rules and cached catalogs; /v1/models can trigger
// upstream discovery and is not an appropriate source for this editor.
export async function readCatalog(signal) {
  let partial = false;
  const [providers, nodes, custom, disabled, aliasData, comboData] = await Promise.all([
    "/api/providers?include=models", "/api/provider-nodes", "/api/models/custom",
    "/api/models/disabled", "/api/models/alias", "/api/combos",
  ].map(url => read(url, signal).catch(() => { partial = true; return {}; })));
  const connections = providers.connections || [];
  const aliases = aliasRows(aliasData.aliases);
  const groups = buildModelGroups({
    connections: connections.filter(c => c.isActive !== false),
    allConnections: connections,
    liveModels: providers.liveModels,
    providerNodes: nodes.nodes,
    customModels: custom.models,
    disabledModels: disabled.disabled,
    modelAliases: Object.fromEntries(aliases.map(a => [a.value, a.detail])),
  });
  const models = new Map();
  for (const [providerId, group] of Object.entries(groups)) {
    // The shared picker handles individual IDs but not the provider-wide sentinel.
    if ([providerId, group.alias].some(key => disabled.disabled?.[key]?.includes("*"))) continue;
    for (const { value, name, isPlaceholder } of group.models) {
      if (!isPlaceholder && value && !models.has(value)) models.set(value, { value, detail: [group.name, name].filter(Boolean).join(" · ") });
    }
  }
  const combos = (comboData.combos || []).filter(c => c.name && (!c.kind || c.kind === "llm"))
    .map(c => ({ value: c.name, detail: c.models?.filter(m => typeof m === "string").join(", ") }));
  return { models: [...models.values()], aliases, combos, partial };
}

export function aliasError(alias, model) {
  if (!/^[\p{L}\p{M}\p{N}_.-]+$/u.test(alias) || alias.length > 512) return "name";
  if (!/^[^\s/]+\/\S+$/u.test(model) || model.length > 512) return "model";
  return null;
}

// The provider UI's PUT is an upsert. Recheck names just before creating so a
// stale picker does not repoint an existing alias or shadow a combo.
export async function createAlias(alias, model) {
  const invalid = aliasError(alias, model);
  if (invalid) return invalid;
  const [{ aliases }, { combos }] = await Promise.all([read("/api/models/alias"), read("/api/combos")]);
  if (Object.hasOwn(aliases, alias) || combos.some(c => c.name === alias)) return "taken";
  const res = await fetch("/api/models/alias", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ alias, model }),
  });
  if (!res.ok || !(await res.json()).success) throw new Error("Could not create alias");
  return null;
}
