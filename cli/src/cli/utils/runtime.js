const os = require("node:os");
const path = require("node:path");

// Match src/lib/dataDir.js. Resolve relative overrides before the server changes
// its working directory to the standalone app; every child uses the same path.
function getDataDir() {
  const configured = process.env.DATA_DIR;
  if (configured && !(process.platform === "win32" && configured.startsWith("/"))) {
    return path.resolve(configured);
  }
  if (process.platform === "win32") {
    const roaming = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(roaming, "vela");
  }
  return path.join(os.homedir(), ".vela");
}

module.exports = { getDataDir };
