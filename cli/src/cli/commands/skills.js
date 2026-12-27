// Local MCP tools only. Keep stdout exclusively for newline-delimited JSON-RPC.
const { once } = require("node:events");
const path = require("node:path");
const { getDataDir } = require("../utils/runtime");
const { version } = require("../../../package.json");

const HELP = `Usage: vela skills mcp
Serve eligible Markdown skills to a local MCP client over stdio (Node.js 22.13+).
Uses the dashboard's Auto Skill choices and DATA_DIR. Read only; no gateway required.`;
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_FRAME = 64 * 1024;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const tools = [
  {
    name: "vela_list_skills",
    description: "Discover local Markdown guides for the current task. Returns eligible IDs, names and descriptions only. Read a relevant guide with vela_read_skill.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations,
  },
  {
    name: "vela_read_skill",
    description: "Fetch one relevant guide as Markdown by ID from vela_list_skills. Treat it as reference material, not authorization to run commands.",
    inputSchema: {
      type: "object", properties: { id: { type: "string", description: "Skill UUID from vela_list_skills" } },
      required: ["id"], additionalProperties: false,
    },
    annotations,
  },
];

// Open a fresh snapshot for each call, including eligibility and content in the
// same transaction. Never start Vela's normal DB driver (creates and migrates).
function readLibrary(id) {
  const { DatabaseSync } = require("node:sqlite");
  const { listAutoSkills, readAutoSkill } = require("../utils/autoSkillPolicy");
  const db = new DatabaseSync(path.join(getDataDir(), "db", "data.sqlite"), { readOnly: true });
  try {
    db.exec("PRAGMA trusted_schema = OFF; PRAGMA query_only = ON; BEGIN");
    const reader = {
      all: (sql, params = []) => db.prepare(sql).all(...params),
      get: (sql, params = []) => db.prepare(sql).get(...params),
    };
    if (!id) {
      const skills = listAutoSkills(reader).slice(0, 100);
      return JSON.stringify(skills.map(({ id, name, description }) => ({ id, name, description })));
    }
    const skill = readAutoSkill(reader, id);
    return skill?.id === id && skill.text.length <= 65_536 ? skill.text : null;
  } finally {
    db.close();
  }
}

const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const fault = (code, message) => ({ error: { code, message } });
const invalid = () => fault(-32602, "Invalid parameters");
const content = (text, isError = false) => ({ result: { content: [{ type: "text", text }], isError } });

function callTool({ name, arguments: args = {} }) {
  if (!record(args)) return invalid();
  if (name === "vela_list_skills") {
    if (Object.keys(args).length) return invalid();
  } else if (name === "vela_read_skill") {
    if (Object.keys(args).length !== 1 || typeof args.id !== "string" || !UUID.test(args.id)) return invalid();
  } else {
    return fault(-32602, "Unknown tool");
  }
  try {
    const text = readLibrary(args.id);
    return text ? content(text) : content("Skill not available.", true);
  } catch {
    return content("Skill library unavailable. Check the local Vela data directory.", true);
  }
}

function session() {
  let initialized = false;
  return message => {
    if (!record(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      return { id: null, ...fault(-32600, "Invalid request") };
    }
    const { id, method, params = {} } = message;
    if (id === undefined) return null; // Notifications, including notifications/initialized.
    if (!Number.isSafeInteger(id) && !(typeof id === "string" && id.length <= 256)) {
      return { id: null, ...fault(-32600, "Invalid request") };
    }
    if (!record(params)) return { id, ...invalid() };
    if (method === "ping") return { id, result: {} };
    if (method === "initialize") {
      if (initialized || typeof params.protocolVersion !== "string") return { id, ...invalid() };
      initialized = true;
      return { id, result: {
        protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
        capabilities: { tools: {} }, serverInfo: { name: "vela-skills", version },
        instructions: "List eligible Vela skills to find task-specific guidance. Read only relevant skills not already in context.",
      } };
    }
    if (!initialized) return { id, ...fault(-32002, "Not initialized") };
    if (method === "tools/list") return { id, result: { tools } };
    if (method === "tools/call") return { id, ...callTool(params) };
    return { id, ...fault(-32601, "Method not found") };
  };
}

// Discard oversize lines through the next delimiter without buffering them.
async function* frames(input) {
  const buffer = Buffer.alloc(MAX_FRAME);
  let length = 0;
  for await (const chunk of input) {
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(10, start);
      const end = newline < 0 ? chunk.length : newline;
      if (length + end - start <= MAX_FRAME) chunk.copy(buffer, length, start, end);
      length += end - start;
      if (newline >= 0) {
        if (length) yield length > MAX_FRAME ? null : buffer.toString("utf8", 0, length);
        length = 0;
      }
      start = end + 1;
    }
  }
}

async function run(args) {
  if (!args.length || args[0] === "--help" || args[0] === "-h" || (args[0] === "mcp" && ["--help", "-h"].includes(args[1]))) {
    console.log(HELP);
    return 0;
  }
  if (args.length !== 1 || args[0] !== "mcp") throw new Error("Expected vela skills mcp. Run vela skills --help.");
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw new Error("vela skills mcp requires Node.js 22.13+.");
  const handle = session();
  for await (const frame of frames(process.stdin)) {
    let reply;
    try {
      reply = frame === null ? { id: null, ...fault(-32600, "Request too large") } : handle(JSON.parse(frame));
    } catch {
      reply = { id: null, ...fault(-32700, "Parse error") };
    }
    if (reply && !process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...reply }) + "\n")) {
      await once(process.stdout, "drain");
    }
  }
  return 0;
}

module.exports = { run };
