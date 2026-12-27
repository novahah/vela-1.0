// cli/src/cli/commands/browser.js — Node / Vela CLI and dashboard browser diagnostics.
const { spawn, execFile } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { existsSync } = require("node:fs");
const { homedir } = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const exec = promisify(execFile);

function executable() {
  // The systemd user service generally does not inherit the login shell's npm PATH.
  const local = path.join(homedir(), ".npm-global", "bin", "agent-browser");
  return process.env.VELA_AGENT_BROWSER_BIN || (existsSync(local) ? local : "agent-browser");
}

function browserEnv(env, session) {
  const result = { ...env, AGENT_BROWSER_SESSION: session };
  if (!result.AGENT_BROWSER_EXECUTABLE_PATH && existsSync("/usr/bin/chromium")) {
    result.AGENT_BROWSER_EXECUTABLE_PATH = "/usr/bin/chromium";
  }
  return result;
}

// Only the local CLI forwards arguments. Keep stdout clean for MCP clients.
function run(args) {
  const session = process.env.AGENT_BROWSER_SESSION || (args[0] === "mcp" ? `vela-${randomUUID()}` : "vela");
  const child = spawn(executable(), args.length ? args : ["--help"], {
    stdio: "inherit", env: browserEnv(process.env, session), shell: false,
  });
  const stop = () => child.kill("SIGTERM");
  process.once("SIGTERM", stop);
  child.once("close", () => process.removeListener("SIGTERM", stop));
  return new Promise((resolve, reject) => {
    child.once("error", err => reject(err.code === "ENOENT" ? new Error("Install agent-browser: npm i -g agent-browser@0.45.1") : err));
    child.once("exit", code => resolve(code ?? 1));
  });
}

// The web dashboard gets a fixed, offline self-test, never a command or URL proxy.
function diagnosticRunner() {
  const { HOME, PATH, LANG, XDG_RUNTIME_DIR, AGENT_BROWSER_EXECUTABLE_PATH } = process.env;
  const env = browserEnv({ HOME, PATH, LANG, XDG_RUNTIME_DIR, AGENT_BROWSER_EXECUTABLE_PATH,
    AGENT_BROWSER_IDLE_TIMEOUT_MS: "30000" }, `vela-test-${randomUUID()}`);
  const binary = executable();
  return async (...args) => (await exec(binary, args, {
    env, timeout: 12000, maxBuffer: 128 * 1024, windowsHide: true,
  })).stdout.trim();
}

async function browserVersion() {
  try {
    const version = await diagnosticRunner()("--version");
    return /^agent-browser [\d.]+$/.test(version) ? version.split(" ")[1] : null;
  } catch { return null; }
}

async function testBrowser() {
  const invoke = diagnosticRunner();
  async function command(...args) {
    const result = JSON.parse(await invoke("--json", ...args));
    if (!result.success) throw new Error("Browser check failed");
    return result.data;
  }
  try {
    const page = `<title>Vela</title><button onclick="document.title='Vela OK'">Vela</button>`;
    await command("open", `data:text/html,${encodeURIComponent(page)}`);
    const { refs } = await command("snapshot", "-i");
    const ref = Object.keys(refs).find(id => refs[id].role === "button" && refs[id].name === "Vela");
    if (!ref) throw new Error("Missing test button");
    await command("click", `@${ref}`);
    if ((await command("get", "title")).title !== "Vela OK") throw new Error("Click failed");
  } finally {
    await command("close");
  }
}

module.exports = { run, browserVersion, testBrowser };
