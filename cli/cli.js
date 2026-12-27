#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { isIP } = require("node:net");
const { spawn } = require("node:child_process");
const pkg = require("./package.json");
const { getDataDir } = require("./src/cli/utils/runtime");
const {
  getPidFilePath, readPidRecord, writePidRecord, removePidRecordIfOwner, isPidAlive,
} = require("./src/cli/utils/launcherProcess");

const DEFAULT_PORT = 20128;
const DEFAULT_HOST = "127.0.0.1";
const HELP = `Vela ${pkg.version} — cổng AI cục bộ

Cách dùng: vela [tùy chọn]

Tùy chọn:
  -p, --port <port>   Cổng máy chủ (mặc định: ${DEFAULT_PORT})
  -H, --host <host>   Địa chỉ lắng nghe (mặc định: ${DEFAULT_HOST})
  -n, --no-browser    Giữ máy chủ chạy trực tiếp mà không mở giao diện
  -l, --log           Hiển thị nhật ký máy chủ
  --no-thinking-logo  Tắt biểu tượng trạng thái suy nghĩ trên desktop Linux
  -t, --tray          Chạy với biểu tượng khay hệ thống thay vì thanh thực đơn
  -h, --help          Hiển thị trợ giúp này
  -v, --version       Hiển thị phiên bản

Lệnh:
  browser [tham số…]  Chạy agent-browser (dùng "vela browser mcp" cho stdio MCP)
  skills mcp          Cung cấp Auto Skills hợp lệ qua stdio cục bộ (chỉ đọc)
  show [công cụ…]     Kiểm tra cấu hình CLI cục bộ (chỉ đọc; đã che khóa)
  xai video --help    Dùng cổng Vela đang chạy để tạo video

Đặt DATA_DIR để dùng thư mục dữ liệu Vela riêng.`;

async function main(args) {
  if (args[0] === "browser") return require("./src/cli/commands/browser").run(args.slice(1));
  if (args[0] === "skills") return require("./src/cli/commands/skills").run(args.slice(1));
  // Informational commands never launch a server or install runtime packages.
  if (args[0] === "show") return require("./src/cli/commands/show").run(args.slice(1));
  if (args[0] === "xai" && args[1] === "video") {
    return require("./src/cli/commands/xaiVideo").run(args.slice(2));
  }

  let port = DEFAULT_PORT;
  let host = DEFAULT_HOST;
  let foreground = !process.stdin.isTTY;
  let tray = false;
  let log = false;
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--help": case "-h": console.log(HELP); return 0;
      case "--version": case "-v": console.log(pkg.version); return 0;
      case "--no-browser": case "-n": foreground = true; break;
      case "--no-thinking-logo": process.env.VELA_THINKING_LOGO = "0"; break;
      case "--log": case "-l": log = true; break;
      case "--tray": case "-t": tray = true; break;
      case "--port": case "-p": {
        const raw = args[++i];
        port = Number(raw);
        if (!/^\d+$/.test(raw) || port < 1 || port > 65535) throw new Error("Cần --port trong khoảng 1–65535.");
        break;
      }
      case "--host": case "-H":
        host = args[++i];
        if (!host || (!isIP(host) && host !== "localhost")) throw new Error("Cần --host là localhost hoặc địa chỉ IP hợp lệ.");
        break;
      default: throw new Error("Không rõ lệnh hoặc tùy chọn. Chạy `vela --help` để xem cách dùng.");
    }
  }

  const appDir = path.join(__dirname, "app");
  // The wrapper sanitizes client IP headers. Do not fall back to bare Next.js.
  if (!["custom-server.js", "server.js"].every((name) => fs.existsSync(path.join(appDir, name)))) {
    throw new Error("Thiếu bản build máy chủ Vela. Hãy chạy `npm run cli:pack` ở thư mục gốc dự án trước.");
  }
  const dataDir = getDataDir();
  const pidFile = getPidFilePath(dataDir);
  const previous = readPidRecord(pidFile);
  if (previous && (isPidAlive(previous.cliPid) || isPidAlive(previous.serverPid))) {
    throw new Error(`Vela có thể đang dùng ${dataDir}. Hãy dừng phiên đó hoặc chọn DATA_DIR và --port khác.`);
  }
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  process.env.DATA_DIR = dataDir;
  process.env.PORT = String(port);
  process.env.VELA_BIND_HOST = host;
  if (tray) process.env.TRAY_MODE = "1";
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    console.warn(`Khi Vela lắng nghe tại ${host}, thiết bị khác trên mạng có thể truy cập. Dùng --host ${DEFAULT_HOST} nếu chỉ truy cập cục bộ.`);
  }
  launch({ host, port, appDir, pidFile, foreground, tray, log });
}

function launch({ host, port, appDir, pidFile, foreground, tray, log }) {
  const localHost = host === "0.0.0.0" ? DEFAULT_HOST : host === "::" ? "::1" : host;
  const origin = `http://${isIP(localHost) === 6 ? `[${localHost}]` : localHost}:${port}`;
  const url = `${origin}/dashboard`;
  let child;
  let stopping = false;
  let trayReady = false;
  let restartCount = 0;
  let menuStarted = false;

  // Only the child we spawned can be stopped. Never take over another listener,
  // search for processes by name or modify a database to recover from a crash.
  function stopServer() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    const server = child;
    return new Promise((resolve) => {
      const timeout = setTimeout(() => server.kill("SIGKILL"), 5000);
      server.once("close", () => { clearTimeout(timeout); resolve(); });
      server.kill("SIGTERM");
    });
  }

  async function shutdown(code = 0, background = false) {
    if (stopping) return;
    stopping = true;
    const { killTray } = require("./src/cli/tray/tray");
    await Promise.all([stopServer(), killTray()]);
    removePidRecordIfOwner(pidFile, process.pid);
    if (background) {
      // Release our port and PID record before the new launcher starts. Hiding
      // the window is not permission to enable startup on subsequent logins.
      const bg = spawn(process.execPath, [__filename, "--tray", "--host", host, "--port", String(port)], {
        detached: true, stdio: "ignore", windowsHide: true,
      });
      bg.unref();
      console.log(`Đang khởi động Vela ở chế độ nền (PID ${bg.pid}): ${url}`);
    }
    process.exit(code);
  }

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => { if (!tray || signal !== "SIGHUP") shutdown(); });
  }

  function openDashboard() {
    const [cmd, args] = process.platform === "darwin" ? ["open", [url]]
      : process.platform === "win32" ? ["explorer.exe", [url]] : ["xdg-open", [url]];
    const browser = spawn(cmd, args, { stdio: "ignore", windowsHide: true });
    browser.on("error", () => console.log(`Hãy mở ${url} trong trình duyệt.`));
    browser.unref();
  }

  async function showInterface() {
    console.log(`Vela ${pkg.version} — ${url}`);
    if (foreground && !tray) return;
    const { initTray } = require("./src/cli/tray/tray");
    initTray({
      port, onQuit: () => shutdown(), onOpenDashboard: openDashboard,
      onReady: () => { trayReady = true; },
      onError: (err) => { if (tray) console.warn(`Khay hệ thống không khả dụng: ${err.message}\nVela vẫn đang chạy tại ${url}`); },
    });
    if (tray) return;
    const { selectMenu, pause } = require("./src/cli/utils/input");
    const api = require("./src/cli/api/client");
    api.configure({ host: localHost, port });
    while (!stopping) {
      const options = ["Mở bảng điều khiển", "Giao diện dòng lệnh", "Ẩn vào khay hệ thống", "Thoát"];
      const selected = await selectMenu(`Vela ${pkg.version}`, options.map((label) => ({ label })), 0, url);
      if (selected === 0) {
        openDashboard();
        await pause("Nhấn Enter để quay lại…");
      } else if (selected === 1) {
        await require("./src/cli/terminalUI").startTerminalUI(port);
      } else if (selected === 2) {
        if (!trayReady) {
          await pause("Khay hệ thống chưa sẵn sàng. Nhấn Enter để quay lại…");
        } else if (process.platform === "darwin") {
          // Keep the existing menubar icon in the interactive login session.
          tray = true;
          process.stdin.setRawMode(false);
          process.stdin.pause();
          console.log(`Vela đang chạy trên thanh thực đơn: ${url}`);
          return;
        } else return shutdown(0, true);
      } else return shutdown();
    }
  }

  function start() {
    if (stopping) return;
    const startedAt = Date.now();
    let ready = false;
    let occupied = false;
    const badge = require("./src/cli/tray/thinkingBadge").createBadge(appDir, log);
    child = spawn(process.execPath, ["--max-old-space-size=6144", path.join(appDir, "custom-server.js")], {
      cwd: appDir, windowsHide: true,
      stdio: ["ignore", log ? "inherit" : "ignore", "pipe", "ipc"],
      env: { ...process.env, HOSTNAME: host, VELA_LAUNCHER: "1", VELA_BADGE_IPC: badge ? "1" : "0" },
    });
    const timer = setTimeout(() => {
      console.error("Vela chưa báo sẵn sàng. Thử lại với --log để xem chi tiết.");
      shutdown(1);
    }, 30000);
    child.stderr.on("data", (data) => {
      if (log) process.stderr.write(data);
      if (data.includes("EADDRINUSE")) occupied = true;
    });
    child.on("error", (err) => console.error(`Máy chủ Vela: ${err.message}`));
    // A successful connection to a port does not identify the application bound
    // to it. Only activate local controls after this child confirms it bound.
    child.on("message", (message) => {
      if (message?.velaBadge && !stopping) return badge?.update(message.velaBadge);
      if (!message?.velaReady || ready || stopping) return;
      clearTimeout(timer);
      ready = true;
      try {
        writePidRecord(pidFile, { cliPid: process.pid, serverPid: child.pid, port, exe: path.basename(process.execPath) });
      } catch (err) {
        console.error(`Không thể ghi nhận tiến trình Vela: ${err.message}`);
        return shutdown(1);
      }
      if (!menuStarted) {
        menuStarted = true;
        showInterface().catch((err) => { console.error(err.message); shutdown(1); });
      }
    });
    child.once("close", (code) => {
      badge?.close();
      clearTimeout(timer);
      child = null;
      if (stopping) return;
      if (occupied && !ready) {
        console.error(`Cổng ${port} đang được sử dụng. Tiến trình khác vẫn được giữ nguyên. Hãy chọn --port khác.`);
        return shutdown(1);
      }
      if (!ready || code === 0) {
        if (!ready) console.error("Vela không thể khởi động. Kiểm tra --port hoặc thử lại với --log.");
        return shutdown(ready ? 0 : 1);
      }
      if (Date.now() - startedAt >= 30000) restartCount = 0;
      if (++restartCount > 2) {
        console.error("Vela đã dừng sau nhiều lỗi máy chủ liên tiếp. Thử lại với --log để xem chi tiết.");
        return shutdown(1);
      }
      console.warn("Máy chủ Vela dừng bất ngờ. Đang khởi động lại…");
      setTimeout(start, restartCount * 1000);
    });
  }
  start();
}

main(process.argv.slice(2)).then((code) => {
  if (code !== undefined) process.exitCode = code;
}).catch((err) => {
  console.error(`Vela: ${err.message}`);
  process.exitCode = 1;
});
