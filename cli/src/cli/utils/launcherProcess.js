// Launcher records are informational only. A port, executable name or stale
// PID is not evidence of ownership. Stop only the child started by this CLI.
const fs = require("node:fs");
const path = require("node:path");

const PID_FILE_NAME = "launcher.pid";

function getPidFilePath(dataDir) {
  return path.join(dataDir, PID_FILE_NAME);
}

function toPid(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * @param {string} file
 * @param {{ cliPid: number, serverPid: number|null, port: number, exe: string }} record
 */
function writePidRecord(file, record) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(record));
  fs.renameSync(tmp, file);
}

/** @returns {{ cliPid: number, serverPid: number|null, port: number|null, exe: string } | null} */
function readPidRecord(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const cliPid = toPid(parsed.cliPid);
  if (!cliPid || typeof parsed.exe !== "string" || !parsed.exe) return null;
  return {
    cliPid,
    serverPid: toPid(parsed.serverPid),
    port: Number.isSafeInteger(parsed.port) ? parsed.port : null,
    exe: parsed.exe,
  };
}

function removePidRecordIfOwner(file, ownerPid) {
  const record = readPidRecord(file);
  if (!record || record.cliPid !== ownerPid) return;
  try { fs.unlinkSync(file); } catch { /* already removed */ }
}

function isPidAlive(pid, { kill = process.kill.bind(process) } = {}) {
  if (!toPid(pid)) return false;
  try {
    kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === "EPERM";
  }
}

module.exports = { getPidFilePath, writePidRecord, readPidRecord, removePidRecordIfOwner, isPidAlive };
