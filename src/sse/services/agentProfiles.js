// src/sse/services/agentProfiles.js — request/attempt-scoped selection, never a routing override.
import { stripThinkingSuffix } from "open-sse/translator/concerns/thinkingUnified.js";
import { getProviderAlias } from "@/shared/constants/providers.js";
import { parseModel, resolveModelAlias } from "./model.js";

const active = profile => profile.enabled && (profile.system.trim() || profile.rules.trim());

// Capture the user's choice before rotation, nested combos, fusion or capacity adapters.
// A stale assignment to a deleted alias must not match a bare model with the same name.
export async function requestedProfile(config, requested, isCombo) {
  if (!config?.enabled || requested.includes("/")) return null;
  const key = isCombo ? "combos" : "aliases";
  const match = config.profiles.find(p => active(p) && p[key].includes(requested));
  if (!match || isCombo) return match ?? null;
  return (await resolveModelAlias(requested)) ? match : null;
}

function modelProfile(profiles, { provider, model, prefix, modelStr, requestedModel }) {
  const enabled = profiles.filter(active);
  const clean = stripThinkingSuffix(model);
  const names = clean === model ? [model] : [model, clean];
  // The router strips the context marker before dispatch. An explicitly
  // assigned variant wins over its base without forwarding the marker.
  if (requestedModel === `${model}[1m]`) names.unshift(requestedModel);
  // Provider IDs, built-in shorthands, and the compatible node's public prefix
  // all identify the same model. A slash belongs to the qualified identifier:
  // e.g. openai/foo is NOT a bare match on openrouter/openai/foo.
  const routePrefix = modelStr.includes("/") ? modelStr.split("/", 1)[0] : null;
  const prefixes = new Set([provider, getProviderAlias(provider), prefix, routePrefix]);
  for (const name of names) {
    const match = enabled.find(p => p.models.some(target => {
      if (!target.endsWith(`/${name}`)) return false;
      const parsed = parseModel(target);
      return parsed.model === name && (parsed.provider === provider || prefixes.has(parsed.providerAlias));
    }));
    if (match) return match;
  }
  for (const name of names) {
    if (name.includes("/")) continue;
    const match = enabled.find(p => p.models.includes(name));
    if (match) return match;
  }
  return null;
}

function profilePrompt(selected) {
  const parts = [];
  for (const text of [selected?.system, selected?.rules]) {
    if (text?.trim() && !parts.some(part => part.trim() === text.trim())) parts.push(text);
  }
  // Preserve indentation and blank lines in the original Markdown.
  return parts.join("\n\n");
}

// One profile is one source. Global Markdown and legacy presets stay saved,
// but are not fallback rules or examples for an unassigned model.
export function chatPromptOptions(settings, requested, route) {
  const config = settings.agentProfiles;
  const selected = config?.enabled ? requested || modelProfile(config.profiles, route) : null;
  const agentPrompt = profilePrompt(selected);
  // A client may replay the system message from another model, including a
  // now-disabled profile. Match complete injections, longest first.
  const replayedProfiles = config?.enabled
    ? [...new Set(config.profiles.map(profilePrompt).filter(text => text && text !== agentPrompt))].sort((a, b) => b.length - a.length)
    : [];
  return { agentPrompt, replayedProfiles };
}
