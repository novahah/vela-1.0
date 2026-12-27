// Read-only config inspection for `vela show`. Keep field names in sync with
// the dashboard routes in src/app/api/cli-tools/<tool>-settings/route.js.
const fs = require("fs");
const path = require("path");
const os = require("os");

const home = () => os.homedir();
const isStr = (v) => typeof v === "string" && v.length > 0;

// Drop trailing commas (JSONC) outside string literals, so values like "a,}" survive.
function stripTrailingCommas(text) {
  return text.replace(/("(?:\\.|[^"\\])*")|,(\s*[}\]])/g, (m, str, tail) => str ?? tail);
}

function readJson(file) {
  try {
    return JSON.parse(stripTrailingCommas(fs.readFileSync(file, "utf8")));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw new Error(`Cannot parse ${file}`);
  }
}

// confbox (TOML/YAML) is ESM-only; loaded lazily so other tools don't need it.
async function toml() {
  return import("confbox");
}

// ── Claude Code ─────────────────────────────────────────────────────────────
const CLAUDE_MODELS = [
  { flag: "fable", envKey: "ANTHROPIC_DEFAULT_FABLE_MODEL" },
  { flag: "opus", envKey: "ANTHROPIC_DEFAULT_OPUS_MODEL" },
  { flag: "sonnet", envKey: "ANTHROPIC_DEFAULT_SONNET_MODEL" },
  { flag: "haiku", envKey: "ANTHROPIC_DEFAULT_HAIKU_MODEL" },
];
const claudePath = () => path.join(home(), ".claude", "settings.json");

const claude = {
  id: "claude",
  name: "Claude Code",
  paths: () => [claudePath()],
  async show() {
    const env = readJson(claudePath())?.env || {};
    const models = {};
    if (isStr(env.ANTHROPIC_MODEL)) models.main = env.ANTHROPIC_MODEL;
    for (const m of CLAUDE_MODELS) if (isStr(env[m.envKey])) models[m.flag] = env[m.envKey];
    return { baseUrl: env.ANTHROPIC_BASE_URL, apiKey: env.ANTHROPIC_AUTH_TOKEN, models };
  },
};

// ── OpenAI Codex CLI ────────────────────────────────────────────────────────
const codexPath = () => path.join(home(), ".codex", "config.toml");

const codex = {
  id: "codex",
  name: "OpenAI Codex CLI",
  paths: () => [codexPath()],
  async show() {
    let cfg;
    try {
      const { parseTOML } = await toml();
      cfg = parseTOML(fs.readFileSync(codexPath(), "utf8")) || {};
    } catch (err) {
      if (err.code === "ENOENT") return {};
      throw new Error(`Cannot parse ${codexPath()}`);
    }
    const p = cfg.model_providers?.["vela"];
    if (!p) return {};
    const auth = p?.http_headers?.Authorization;
    return {
      baseUrl: p?.base_url,
      apiKey: isStr(auth) ? auth.replace(/^Bearer\s+/i, "") : undefined,
      models: {
        ...(isStr(cfg.model) ? { main: cfg.model } : {}),
        ...(isStr(cfg.agents?.default_subagent_model) ? { subagent: cfg.agents.default_subagent_model } : {}),
      },
      // Codex only routes through Vela when this provider is the active one.
      active: cfg.model_provider === "vela",
    };
  },
};

// ── OpenCode ────────────────────────────────────────────────────────────────
const opencodePath = () => path.join(home(), ".config", "opencode", "opencode.json");

const opencode = {
  id: "opencode",
  name: "OpenCode",
  paths: () => [opencodePath()],
  async show() {
    const cfg = readJson(opencodePath()) || {};
    const p = cfg.provider?.["vela"];
    if (!p) return {};
    const models = {};
    if (isStr(cfg.model)) models.main = cfg.model;
    if (isStr(cfg.agent?.explorer?.model)) models.explorer = cfg.agent.explorer.model;
    const listed = Object.keys(p?.models || {});
    if (listed.length) models.available = listed.join(", ");
    return { baseUrl: p?.options?.baseURL, apiKey: p?.options?.apiKey, models, active: !!cfg.model?.startsWith("vela/") };
  },
};

// ── Factory Droid ───────────────────────────────────────────────────────────
const droidPath = () => path.join(home(), ".factory", "settings.json");
const isDroidVela = (m) => m.id?.startsWith("custom:Vela");

const droid = {
  id: "droid",
  name: "Factory Droid",
  paths: () => [droidPath()],
  async show() {
    const ours = (readJson(droidPath())?.customModels || []).filter(isDroidVela);
    return {
      baseUrl: ours[0]?.baseUrl,
      apiKey: ours[0]?.apiKey,
      models: ours.length ? { main: ours[0].model, ...(ours.length > 1 ? { available: ours.map((m) => m.model).join(", ") } : {}) } : {},
    };
  },
};

// ── Crush ───────────────────────────────────────────────────────────────────
const crushPath = () => path.join(process.env.XDG_CONFIG_HOME || path.join(home(), ".config"), "crush", "crush.json");

const crush = {
  id: "crush",
  name: "Crush",
  paths: () => [crushPath()],
  async show() {
    const p = readJson(crushPath())?.providers?.["vela"];
    const ids = (p?.models || []).map((m) => m.id).filter(isStr);
    return { baseUrl: p?.base_url, apiKey: p?.api_key, models: ids.length ? { main: ids[0] } : {} };
  },
};

// ── Kilo Code (CLI auth only; VS Code settings left to the dashboard) ───────
const kiloPath = () => path.join(home(), ".local", "share", "kilo", "auth.json");

const kilo = {
  id: "kilo",
  name: "Kilo Code CLI",
  paths: () => [kiloPath()],
  async show() {
    const a = readJson(kiloPath())?.["openai-compatible"];
    return { baseUrl: a?.baseUrl, apiKey: a?.apiKey, models: isStr(a?.model) ? { main: a.model } : {} };
  },
};

// ── Cline CLI ───────────────────────────────────────────────────────────────
const clineDir = () => path.join(home(), ".cline", "data");
const clineState = () => path.join(clineDir(), "globalState.json");
const clineSecrets = () => path.join(clineDir(), "secrets.json");

const cline = {
  id: "cline",
  name: "Cline CLI",
  paths: () => [clineState(), clineSecrets()],
  async show() {
    const st = readJson(clineState()) || {};
    const models = {};
    if (isStr(st.openAiModelId)) models.act = st.openAiModelId;
    if (isStr(st.planModeOpenAiModelId)) models.plan = st.planModeOpenAiModelId;
    return {
      baseUrl: st.openAiBaseUrl,
      apiKey: readJson(clineSecrets())?.openAiApiKey,
      models,
      active: st.actModeApiProvider === "openai",
    };
  },
};

// ── Pi (pi-coding-agent) ────────────────────────────────────────────────────
// Prefers ~/.pi/agent/models.json; an existing legacy ~/.pi/models.json is used instead.
const piPath = () => {
  const agent = path.join(home(), ".pi", "agent", "models.json");
  const root = path.join(home(), ".pi", "models.json");
  return !fs.existsSync(agent) && fs.existsSync(root) ? root : agent;
};

const pi = {
  id: "pi",
  name: "Pi",
  paths: () => [piPath()],
  async show() {
    const p = readJson(piPath())?.providers?.["vela"];
    const ids = (p?.models || []).map((m) => (typeof m === "string" ? m : m?.id)).filter(isStr);
    return {
      baseUrl: p?.baseUrl,
      apiKey: p?.apiKey,
      models: ids.length ? { main: ids[0], ...(ids.length > 1 ? { available: ids.join(", ") } : {}) } : {},
    };
  },
};

// ── Oh My Pi ────────────────────────────────────────────────────────────────
// Proxy discovery lists every server model under /model, so no model is written.
// The dashboard also mirrors the key into agent.db; models.yml is the primary
// source, so that best-effort sqlite write is skipped here.
const ompPath = () => path.join(home(), ".omp", "agent", "models.yml");

async function readYaml(file) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch (err) { if (err.code === "ENOENT") return null; throw err; }
  try {
    const { parseYAML } = await toml();
    return parseYAML(text) || {};
  } catch (err) {
    throw new Error(`Cannot parse ${file}`);
  }
}

const omp = {
  id: "omp",
  name: "Oh My Pi",
  paths: () => [ompPath()],
  async show() {
    const p = (await readYaml(ompPath()))?.providers?.["vela"];
    return {
      baseUrl: p?.baseUrl,
      apiKey: p?.apiKey,
      models: p?.discovery?.type === "proxy" ? { main: "(all server models, via discovery)" } : {},
    };
  },
};

const TOOLS = [claude, codex, opencode, droid, crush, kilo, cline, pi, omp];
const TOOL_IDS = TOOLS.map((t) => t.id);
const TOOL_ALIASES = {
  "claude-code": "claude", "claudecode": "claude", "factory": "droid", "kilocode": "kilo",
  "pi-coding-agent": "pi", "oh-my-pi": "omp",
};

function resolveTools(list) {
  const ids = new Set();
  for (const raw of list) {
    const id = String(raw).trim().toLowerCase();
    if (!id) continue;
    if (id === "all") { TOOL_IDS.forEach((t) => ids.add(t)); continue; }
    const real = TOOL_ALIASES[id] || id;
    if (!TOOL_IDS.includes(real)) throw new Error(`Unknown tool "${raw}". Supported: ${TOOL_IDS.join(", ")}, all`);
    ids.add(real);
  }
  return TOOLS.filter((t) => ids.has(t.id));
}

module.exports = { TOOLS, TOOL_IDS, resolveTools };
