// Discovery only: never use the catalogue to authorize requests or rewrite saved targets.
// The registry's `freeTier` group also contains one-time credits and prepaid services.
const MIXED_PROVIDERS = new Set([
  "openrouter", "nous", "kilocode", "kilo-gateway", "cline", "bazaarlink",
]);

const VELA_PROVIDERS = new Set([
  ...MIXED_PROVIDERS,
  "opencode", "kiro", "gemini-cli", "antigravity", "github", "kimchi",
  "gemini", "nvidia", "ollama", "cloudflare-ai", "groq", "cerebras", "mistral",
  "cohere", "api-airforce", "poolside", "huggingface",
  "ollama-local", "local-device", "searxng", "selfhosted-embedding", "selfhosted-stt",
  "selfhosted-tts", "edge-tts", "google-tts", "inworld",
]);

// Only canonical registry IDs belong here. Custom nodes are not built-in providers.
export function isVelaProvider(id) {
  return VELA_PROVIDERS.has(id);
}

const isZero = (value) => value === 0 || (typeof value === "string" && /^0(?:\.0+)?$/.test(value));

export function isVelaModel(providerId, model) {
  const id = model?.id;
  if (!isVelaProvider(providerId) || typeof id !== "string" || !id) return false;
  if (model.isFree === false || model.tier === "paid") return false;
  // Account quotas apply to the provider as a whole. Mixed marketplaces instead
  // require positive evidence for each model; missing prices are not zero.
  if (!MIXED_PROVIDERS.has(providerId)) return true;
  const { pricing } = model;
  if (pricing && [pricing.prompt, pricing.completion, pricing.request].some((cost) => cost != null && !isZero(cost))) return false;
  if (model.isFree === true || model.tier === "free" || (isZero(pricing?.prompt) && isZero(pricing?.completion))) return true;
  if (providerId === "cline") return id.startsWith("cline-free/");
  if (providerId === "openrouter" && id === "openrouter/free") return true;
  if ((providerId === "kilocode" || providerId === "kilo-gateway") && id === "kilo-auto/free") return true;
  return id.endsWith(":free");
}

export function velaCatalogModels(providerId, models) {
  return models.filter((model) => isVelaModel(providerId, model));
}
