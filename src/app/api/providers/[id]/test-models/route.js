import { NextResponse } from "next/server";
import { getProviderConnectionById } from "@/lib/localDb";
import { getProviderModels, PROVIDER_ID_TO_ALIAS } from "open-sse/config/providerModels.js";
import REGISTRY from "open-sse/providers/registry/index.js";
import { isOpenAICompatibleProvider, isAnthropicCompatibleProvider } from "@/shared/constants/providers";
import { getDisabledModels } from "@/lib/disabledModelsDb";
import { APP_CONFIG } from "@/shared/constants/config";
import { pingModelByKind } from "@/app/api/models/test/ping";

const MAX_PARALLEL_CHECKS = 3;
const runningChecks = new Set();
const reservedPrefixes = new Set(REGISTRY.flatMap(({ id, alias, aliases = [] }) =>
  [id, alias, ...aliases].filter(Boolean).map(value => value.toLowerCase())
));

// Match the dashboard: built-ins take precedence over node prefixes, and a
// slash splits the model path. Use the node ID in either case.
function compatiblePrefix(connection) {
  const configured = connection.providerSpecificData?.prefix;
  const prefix = typeof configured === "string" && configured.trim();
  if (!prefix || reservedPrefixes.has(prefix.toLowerCase()) || /[/\p{Cc}]/u.test(prefix)) return connection.provider;
  return prefix;
}

function enabledModels(models, disabled) {
  const unique = new Map();
  for (const model of models) {
    const rawId = model?.id || model?.name;
    const id = typeof rawId === "string" && rawId.trim();
    if (!id || model.isDisabled || model.isActive === false || disabled.has(id)) continue;
    const kind = model.kind || model.type || "llm";
    const key = `${kind}:${id}`;
    if (!unique.has(key)) unique.set(key, { id, kind, name: model.name || id });
  }
  return Array.from(unique.values());
}

/**
 * POST /api/providers/[id]/test-models
 * id = connectionId — used only to resolve provider + model list.
 * Actual requests go through the internal endpoint that matches each model kind.
 */
export async function POST(request, { params }) {
  const { id } = await params;
  const signal = request?.signal;
  if (runningChecks.has(id)) {
    return NextResponse.json({ error: "Model check already running" }, { status: 409 });
  }
  runningChecks.add(id);
  try {
    signal?.throwIfAborted();
    const connection = await getProviderConnectionById(id);
    if (!connection) {
      return NextResponse.json({ error: "Connection not found" }, { status: 404 });
    }

    if (connection.isActive === false) return NextResponse.json({ error: "Connection disabled" }, { status: 400 });
    const providerId = connection.provider;
    const isCompatible = isOpenAICompatibleProvider(providerId) || isAnthropicCompatibleProvider(providerId);
    const alias = isCompatible ? compatiblePrefix(connection) : (PROVIDER_ID_TO_ALIAS[providerId] || providerId);
    const disabledByAlias = await getDisabledModels();
    const disabled = new Set([...(disabledByAlias[providerId] || []), ...(disabledByAlias[alias] || [])]);
    if (disabled.has("*")) return NextResponse.json({ error: "All models disabled" }, { status: 400 });
    let models = isCompatible ? [] : getProviderModels(alias);

    const baseUrl = `http://127.0.0.1:${process.env.PORT || APP_CONFIG.appPort}`;

    // Compatible providers: fetch live model list
    if (isCompatible) {
      try {
        const modelsRes = await fetch(`${baseUrl}/api/providers/${encodeURIComponent(id)}/models`, { signal });
        if (modelsRes.ok) {
          const data = await modelsRes.json();
          models = Array.isArray(data.models) ? data.models : [];
        }
      } catch { /* fallback to empty */ }
    }

    signal?.throwIfAborted();
    const queue = enabledModels(models, disabled);
    if (!queue.length) {
      return NextResponse.json({ error: models.length ? "No enabled models" : "No models configured for this provider" }, { status: 400 });
    }

    const results = [];
    async function check(index) {
      const { id: modelId, kind, name } = queue[index];
      try {
        const result = await pingModelByKind(`${alias}/${modelId}`, kind, baseUrl);
        results[index] = { modelId, name, ...result };
      } catch {
        results[index] = { modelId, name, ok: false, error: "Model check failed" };
      }
    }

    // Keep the first probe isolated, then fill a bounded pool in catalog order.
    await check(0);
    let cursor = 1;
    async function worker() {
      while (!signal?.aborted && cursor < queue.length) await check(cursor++);
    }
    await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_CHECKS, queue.length - 1) }, worker));
    signal?.throwIfAborted();

    return NextResponse.json({ provider: providerId, connectionId: id, results });
  } catch (error) {
    if (signal?.aborted) return NextResponse.json({ error: "Model check cancelled" }, { status: 499 });
    console.log("Error testing models:", error);
    return NextResponse.json({ error: "Test failed" }, { status: 500 });
  } finally {
    runningChecks.delete(id);
  }
}
