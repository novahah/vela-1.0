const path = require("node:path");
const { spawn } = require("node:child_process");

// One badge per gateway. Only phase names and counts cross the GTK pipe.
function createBadge(appDir, log, launch = spawn) {
  if (process.platform !== "linux" || !process.env.WAYLAND_DISPLAY || process.env.VELA_THINKING_LOGO === "0") return null;
  const active = new Map();
  let helper;
  let last = "";
  let disabled = false;
  function update({ id, phase, tokens, estimated }) {
    if (disabled || !["waiting", "thinking", "answering", "end"].includes(phase)) return;
    const count = Number.isSafeInteger(tokens) && tokens >= 0 ? tokens : null;
    if (phase === "end") active.delete(id);
    else active.set(id, { phase, count, estimated });
    const entries = [...active.values()];
    const current = entries.find(e => e.phase === "thinking") || entries.find(e => e.phase === "answering") || entries[0];
    const total = current ? entries.reduce((sum, e) => sum + (e.count || 0), 0) : count;
    const approx = current ? entries.some(e => e.estimated || e.count == null) : estimated;
    const line = `${current?.phase ?? "end"} ${total ?? "-"} ${approx ? 1 : 0} ${entries.length}`;
    if (line === last) return;
    last = line;
    if (!helper) {
      helper = launch("python3", ["-I", path.join(__dirname, "thinkingBadge.py"),
        path.join(appDir, "public", "icons", "icon-192.png")], {
        stdio: ["pipe", "ignore", log ? "inherit" : "ignore"],
      });
      const stop = () => { disabled = true; active.clear(); };
      helper.on("error", stop);
      helper.on("close", stop);
      helper.stdin.on("error", stop);
    }
    helper.stdin.write(`${line}\n`);
  }
  return { update, close() { helper?.stdin.end(); active.clear(); disabled = true; } };
}

module.exports = { createBadge };
