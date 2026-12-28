import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../../cli/", import.meta.url));
let root;
let env;
let bin;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "vela-cli-"));
  env = {
    HOME: root, USERPROFILE: root, APPDATA: root, DATA_DIR: "", NODE_PATH: "",
    XDG_CONFIG_HOME: path.join(root, "config"), npm_config_offline: "true",
    VELA_PREVIEW: "1", OPENCODE_INFINITE: "0", VELA_CHECK_UPDATES: "0",
  };
  const cli = path.join(root, "cli");
  fs.mkdirSync(cli);
  for (const name of ["cli.js", "src", "package.json"]) {
    fs.cpSync(path.join(source, name), path.join(cli, name), { recursive: true });
  }
  bin = path.join(cli, "cli.js");
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function run(...args) {
  return spawnSync(process.execPath, [bin, ...args], { cwd: root, env, encoding: "utf8", timeout: 5000 });
}

// Simulate the packaged child using only IPC; no ports, credentials, home
// configuration, registry or database required by these tests.
function serverFixture(script) {
  const app = path.join(root, "cli", "app");
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, "server.js"), "");
  fs.writeFileSync(path.join(app, "custom-server.js"), script);
}

describe("private Vela distribution", () => {
  it("has no registry installation, publishing or automatic update hooks", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(source, "package.json"), "utf8"));
    expect(pkg.private).toBe(true);
    expect(pkg.bin).toEqual({ vela: "./cli.js" });
    expect(pkg.scripts.postinstall).toBeUndefined();
    expect(JSON.stringify(pkg.scripts)).not.toMatch(/publish|npm install|npx/);
  });

  it("help, version and invalid commands work without server, dependencies or writes", () => {
    const help = run("--help");
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("Cách dùng: vela [tùy chọn]");
    expect(help.stdout).toContain("--port <port>");
    expect(help.stdout).toContain("--no-browser");
    expect(help.stdout).not.toMatch(/9router|connect|update/i);
    expect(run("--version").stdout).toMatch(/^\d+\.\d+\.\d+/);
    expect(run("show", "--help").stdout).toContain("vela show");
    expect(run("xai", "video", "--help").stdout).toContain("vela xai video");
    expect(run("connect")).toMatchObject({ status: 1, stderr: expect.stringContaining("Không rõ lệnh hoặc tùy chọn") });
    for (const port of ["65536", "20128oops"]) {
      expect(run("--port", port)).toMatchObject({ status: 1, stderr: expect.stringContaining("Cần --port trong khoảng 1–65535") });
    }
    expect(run().stderr).toContain("npm run cli:pack");
    expect(fs.readdirSync(root)).toEqual(["cli"]);
  });

  it.each(["", "separate"])('passes the same absolute DATA_DIR to launcher and child (override: "%s")', (override) => {
    env.DATA_DIR = override;
    serverFixture(`
      const fs = require('node:fs');
      const path = require('node:path');
      const { DATA_DIR, HOSTNAME, PORT, VELA_LAUNCHER } = process.env;
      fs.writeFileSync(path.join(DATA_DIR, 'child.json'), JSON.stringify({ DATA_DIR, HOSTNAME, PORT, VELA_LAUNCHER }));
      process.send({ velaReady: true });
    `);
    const result = run("--no-browser", "--port", "21234");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("http://127.0.0.1:21234/dashboard");
    const dir = path.join(root, override || (process.platform === "win32" ? "vela" : ".vela"));
    expect(JSON.parse(fs.readFileSync(path.join(dir, "child.json"), "utf8"))).toEqual({
      DATA_DIR: dir, HOSTNAME: "127.0.0.1", PORT: "21234", VELA_LAUNCHER: "1",
    });
    expect(fs.readdirSync(dir)).toEqual(["child.json"]);
  });

  it("leaves occupied ports alone without claiming a dashboard is ready", () => {
    serverFixture("console.error('EADDRINUSE'); process.exitCode = 1;");
    const result = run("--port", "21234");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Cổng 21234 đang được sử dụng.");
    expect(result.stderr).toContain("Tiến trình khác vẫn được giữ nguyên.");
    expect(result.stderr).toContain("Hãy chọn --port khác.");
    expect(result.stdout).not.toContain("/dashboard");
  });
});
