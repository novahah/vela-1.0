import { readConfigBackup } from "@/shared/utils/configBackup.js";

// Only counts and flags go to React. Absence resets a setting; it is not an
// explicitly disabled setting (which can still have saved rules or profiles).
function restoreSummary({ payload, summary }) {
  return {
    connections: summary.connections,
    pools: summary.pools,
    keys: summary.keys,
    profiles: summary.profiles,
    legacyKeys: summary.legacyKeys,
    missingKeyAccess: payload.apiKeys.some(key => key.access === undefined),
    rulerEnabled: payload.settings.ruler?.enabled ?? null,
    profilesEnabled: payload.settings.agentProfiles?.enabled ?? null,
    nodes: payload.providerNodes.length,
    combos: payload.combos.length,
    models: payload.customModels.length,
    aliases: Object.keys(payload.modelAliases).length,
    mitmTools: Object.keys(payload.mitmAlias).length,
    pricingProviders: Object.keys(payload.pricing).length,
  };
}

// One selection per mounted page. Ignore late reads (including failures), and
// consume the exact preview once, before any asynchronous submission starts.
export function createPendingRestore() {
  let pending = null;
  return {
    clear() {
      pending = null;
    },
    async preview(file) {
      const selection = {};
      pending = selection;
      try {
        const backup = await readConfigBackup(file);
        if (pending !== selection) return null;
        selection.summary = restoreSummary(backup);
        selection.payload = backup.payload;
        return selection.summary;
      } catch {
        if (pending !== selection) return null;
        pending = null;
        throw new Error("Invalid Vela backup");
      }
    },
    take(summary) {
      if (!summary || pending?.summary !== summary) return null;
      const { payload } = pending;
      pending = null;
      return payload;
    },
  };
}
