import { compatibleEndpoint } from "open-sse/utils/compatibleEndpoint.js";
import { catalogRows } from "@/lib/providerProbe.js";
import { NextResponse } from "next/server";
import { getProviderConnectionById } from "@/models";
import { isOpenAICompatibleProvider, isAnthropicCompatibleProvider } from "@/shared/constants/providers";
import { supportsLiveCatalog } from "@/shared/utils/selectableModels";
import { withModelCapabilities, discoverConnectionModels } from "@/lib/modelCatalog/discovery";
import { getProviderCatalog } from "@/lib/modelCatalog/sync";

/**
 * GET /api/providers/[id]/models - Get models list from provider
 */
async function listModels({ params }, forceRefresh) {
  try {
    const { id } = await params;
    const connection = await getProviderConnectionById(id);

    if (!connection) {
      return NextResponse.json({ error: "Connection not found" }, { status: 404 });
    }

    if (connection.isActive === false || (forceRefresh && !supportsLiveCatalog(connection))) {
      return NextResponse.json({ error: "No active catalog for this account" }, { status: 400 });
    }

    const anthropic = isAnthropicCompatibleProvider(connection.provider);
    if (isOpenAICompatibleProvider(connection.provider) || anthropic) {
      const base = connection.providerSpecificData?.baseUrl;
      if (!base) return NextResponse.json({ error: "Missing base URL" }, { status: 400 });
      const headers = anthropic ? { "x-api-key": connection.apiKey, "anthropic-version": "2023-06-01" }
        : { Authorization: `Bearer ${connection.apiKey}` };
      const response = await fetch(compatibleEndpoint(base, "models"), {
        method: "GET", headers, signal: AbortSignal.timeout(15000), redirect: "error", cache: "no-store",
      });
      if (!response.ok) return NextResponse.json({ error: `Failed to fetch models: ${response.status}` }, { status: response.status });
      const models = catalogRows(await response.json().catch(() => null));
      if (!models) return NextResponse.json({ error: "Invalid model catalog" }, { status: 502 });
      return NextResponse.json({ provider: connection.provider, connectionId: connection.id,
        models: withModelCapabilities(connection.provider, models) });
    }

    const result = supportsLiveCatalog(connection)
      ? await getProviderCatalog(connection.provider, forceRefresh)
      : await discoverConnectionModels(connection);
    if (result.error) return NextResponse.json({ error: result.error }, { status: result.status || 502 });
    const { provider } = connection;
    const prefix = ["nous", "qoder", "qoder-cn"].includes(provider);
    return NextResponse.json({
      provider, connectionId: id,
      models: prefix ? result.models.map((model) => ({ ...model, id: `${provider}/${model.id}` })) : result.models,
      syncedAt: result.syncedAt,
      unsaved: result.unsaved,
      warning: result.warning,
    });
  } catch (error) {
    console.warn("Failed to fetch provider models", error.name);
    return NextResponse.json({ error: "Failed to fetch provider models" }, { status: 500 });
  }
}

export function GET(request, context) {
  return listModels(context, false);
}

export function POST(request, context) {
  return listModels(context, true);
}
