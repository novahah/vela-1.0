import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";

const require = createRequire(import.meta.url);
const lp = require("../../cli/src/cli/utils/launcherProcess.js");

const EXE = path.basename(process.execPath);

describe("launcher PID record", () => {
  let dir;
  let file;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-pid-"));
    file = lp.getPidFilePath(path.join(dir, "nested"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("places the record under the data dir", () => {
    expect(file).toBe(path.join(dir, "nested", "launcher.pid"));
  });

  it("round-trips a record and creates the data dir", () => {
    const record = { cliPid: 111, serverPid: 222, port: 20128, exe: EXE };
    lp.writePidRecord(file, record);
    expect(lp.readPidRecord(file)).toEqual(record);
  });

  it("returns null when the record is missing", () => {
    expect(lp.readPidRecord(file)).toBeNull();
  });

  it("returns null for malformed JSON", () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "{not json");
    expect(lp.readPidRecord(file)).toBeNull();
  });

  it("returns null when PIDs are not positive integers", () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ cliPid: "1; rm -rf /", serverPid: -4, exe: EXE }));
    expect(lp.readPidRecord(file)).toBeNull();
  });

  it("drops an invalid serverPid but keeps a valid cliPid", () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ cliPid: 5, serverPid: "x", port: 1, exe: EXE }));
    expect(lp.readPidRecord(file)).toEqual({ cliPid: 5, serverPid: null, port: 1, exe: EXE });
  });

  it("removes the record only for its owner", () => {
    lp.writePidRecord(file, { cliPid: 111, serverPid: 222, port: 1, exe: EXE });
    lp.removePidRecordIfOwner(file, 999);
    expect(fs.existsSync(file)).toBe(true);
    lp.removePidRecordIfOwner(file, 111);
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe("isPidAlive", () => {
  it("is true for the current process", () => {
    expect(lp.isPidAlive(process.pid)).toBe(true);
  });

  it("is false when the signal probe reports ESRCH", () => {
    const kill = () => { const e = new Error("no such process"); e.code = "ESRCH"; throw e; };
    expect(lp.isPidAlive(1234, { kill })).toBe(false);
  });

  it("is true when the probe reports EPERM (alive, owned by another user)", () => {
    const kill = () => { const e = new Error("not permitted"); e.code = "EPERM"; throw e; };
    expect(lp.isPidAlive(1234, { kill })).toBe(true);
  });

  it("is false for invalid PIDs without probing", () => {
    const kill = () => { throw new Error("should not be called"); };
    expect(lp.isPidAlive(0, { kill })).toBe(false);
    expect(lp.isPidAlive(null, { kill })).toBe(false);
  });
});
