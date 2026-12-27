// tests/unit/auto-skills.test.js — real local library, no gateway or provider.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import policy from "../../cli/src/cli/utils/autoSkillPolicy.js";

const md = (name, description = "A test fixture", body = "Keep this whole.") => ({
  filename: `${name}.md`, text: `---\nname: ${name}\ndescription: ${description}\n---\n${body}`,
});
const mcp = { filename: "tool.json", text: '{"command":"hidden-tool"}' };
let dir, db, library, auto;
const install = async files => {
  await library.addSkills(files);
  const items = await library.listSkills();
  return files.map(file => items.find(entry => entry.filename === file.filename).id);
};
const save = (skillIds, enabled = true) => auto.saveAutoSkillSettings({ enabled, skillIds });
const names = async query => (await auto.selectAutoSkills(query)).map(item => item.name);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "vela-auto-skills-"));
  vi.stubEnv("HOME", dir);
  vi.stubEnv("DATA_DIR", dir);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network request"); }));
  db = await (await import("@/lib/db/driver.js")).getAdapter();
  library = await import("@/lib/db/repos/skillsRepo.js");
  auto = await import("@/lib/autoSkills.js");
});

beforeEach(() => {
  db.run("DELETE FROM kv WHERE scope IN ('skillLibrary', 'autoSkills')");
});

afterAll(() => {
  db?.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("Auto Skill consent", () => {
  it("does not auto-approve names, imitations, MCP or Markdown containing only MCP JSON", async () => {
    const [fake, tool, disguised] = await install([md("code-review"), mcp, { filename: "config.md", text: mcp.text }]);
    expect(await auto.getAutoSkillSettings()).toEqual({ enabled: true, skillIds: [] });
    expect(await names("@code-review")).toEqual([]);
    expect(policy.listAutoSkills(db)).toEqual([]);
    expect(policy.readAutoSkill(db, fake)).toBeNull();
    for (const ids of [[tool], [disguised], [randomUUID()], [fake, fake], [fake, tool], ["agent-browser"]]) {
      await expect(save(ids)).rejects.toMatchObject({ skillCode: "type" });
    }
    await expect(save([fake], "true")).rejects.toThrow("type");
    expect(await auto.getAutoSkillSettings()).toEqual({ enabled: true, skillIds: [] });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rechecks master, opt-ins, deletes and replacements without changing profile settings", async () => {
    const settings = () => db.get("SELECT data FROM settings WHERE id = 1");
    const before = settings();
    const [id] = await install([md("red-panda")]);
    expect(await save([id])).toEqual({ enabled: true, skillIds: [id] });
    expect(await names("/red-panda")).toEqual(["red-panda"]);
    await save([id], false);
    expect(await auto.getAutoSkillSettings()).toEqual({ enabled: false, skillIds: [id] });
    expect(await names("@red-panda")).toEqual([]);
    expect(policy.listAutoSkills(db)).toEqual([]);
    expect(policy.readAutoSkill(db, id)).toBeNull();
    await save([id]);
    await library.removeSkill(id);
    const [replacement] = await install([md("red-panda")]);
    expect(await auto.getAutoSkillSettings()).toEqual({ enabled: true, skillIds: [] });
    expect(policy.readAutoSkill(db, id)).toBeNull();
    expect(policy.readAutoSkill(db, replacement)).toBeNull();
    expect(await names("red panda")).toEqual([]);
    expect(settings()).toEqual(before);
  });

  it("fails closed on a damaged policy", async () => {
    const [id] = await install([md("code-review")]);
    await save([id]);
    db.run("UPDATE kv SET value = ? WHERE scope = 'autoSkills'", ["{"]);
    expect(await auto.getAutoSkillSettings()).toEqual({ enabled: false, skillIds: [] });
    expect(policy.readAutoSkill(db, id)).toBeNull();
    expect(await names("Review this PR")).toEqual([]);
  });
});

describe("Local relevance and disclosure", () => {
  beforeEach(async () => {
    const ids = await install(["api-integration", "code-review", "systematic-debugging", "regression-testing",
      "performance-profiling", "build-release"].map(name => md(name)));
    await save(ids);
  });

  it.each([
    ["api-integration", "Tích hợp API cho ứng dụng", "Handle streaming responses for a REST API"],
    ["code-review", "Rà soát thay đổi trước khi gộp", "Review this pull request"],
    ["systematic-debugging", "Tìm nguyên nhân ứng dụng bị crash", "Debug a flaky exception"],
    ["regression-testing", "Viet kiem thu hoi quy", "Add regression tests"],
    ["performance-profiling", "Ứng dụng chậm và ngốn RAM", "Profile the app's CPU usage"],
    ["build-release", "Đóng gói và triển khai bản mới", "Build and deploy this project"],
  ])("selects %s in either language", async (name, viText, enText) => {
    expect(await names(viText)).toEqual([name]);
    expect(await names(enText)).toEqual([name]);
    expect(await names(`use @${name}`)).toEqual([name]);
  });

  it.each(["Build Vela giúp tôi", "Tự build bản mới rồi test lại", "Biên dịch dự án này", "Đóng gói app thành bản phát hành"])(
    "identifies local build requests: %s", async query => expect(await names(query)).toContain("build-release")
  );

  it.each([
    "Xin chào", "Xin lỗi, hôm nay thời tiết thế nào?", "Review this paragraph", "Build a house", "Test my English", "", null,
    "Give me a crash course in Spanish", "Sửa lỗi chính tả trong đoạn văn", "How was the orchestra performance last night?",
    "Đóng gói hàng hóa để vận chuyển", "Biên dịch câu này sang tiếng Việt", "Phát hành album ca nhạc",
  ])(
    "does not attach skills for %j", async query => expect(await names(query)).toEqual([])
  );

  it("distinguishes software failures from unrelated crashes", async () => {
    expect(await names("Summarize this car crash news article")).toEqual([]);
    expect(await names("Write a poem about the stock market crash")).toEqual([]);
    expect(await names("My app crashes on startup")).toEqual(["systematic-debugging"]);
    expect(await names("Fix build errors")).toEqual(["build-release", "systematic-debugging"]);
  });

  it("ranks explicit references first, honors the limit and inspects both ends of long turns", async () => {
    const result = await names(`@systematic-debugging ${"x".repeat(30_000)} Review this PR and deploy this API`);
    expect(result[0]).toBe("systematic-debugging");
    expect(result).toHaveLength(2);
  });
});

it("matches Vietnamese two-letter words in custom skill descriptions without scanning bodies", async () => {
  const [id] = await install([md("editorial", "Hỗ trợ xử lý lỗi bộ gõ tiếng Việt")]);
  await save([id]);
  expect(await names("Sửa lỗi bộ gõ")).toEqual(["editorial"]);
  expect(await names("Hỗ trợ tôi")).toEqual([]);
  expect(await names("Tôi có lỗi")).toEqual([]);
});

it("exposes only metadata and selects custom skills by folded description, not body text", async () => {
  const file = md("atlas", ">-\n  Import customer records\n  from parquet archives.", "private copper kettle");
  const [id] = await install([file]);
  await save([id]);
  expect(policy.listAutoSkills(db)).toEqual([{ id, name: "atlas", description: "Import customer records from parquet archives." }]);
  expect(await names("find a copper kettle")).toEqual([]);
  expect(await names("import an unrelated file")).toEqual([]);
  expect(await auto.selectAutoSkills("Can I import parquet files?")).toEqual([{ id, name: "atlas", text: file.text }]);
});

it("reads no bodies for warmed negative queries and fetches only the selected full Markdown", async () => {
  const ids = await install([md("alpha"), md("beta"), md("gamma")]);
  await save(ids);
  const get = vi.spyOn(db, "get");
  try {
    const reads = () => get.mock.calls.filter(([, params]) => params?.[0] === "skillLibrary");
    expect(await names("unrelated")).toEqual([]);
    expect(reads()).toHaveLength(0);
    expect(await names("@beta")).toEqual(["beta"]);
    expect(reads().map(([, params]) => params[1])).toEqual([ids[1]]);
  } finally { get.mockRestore(); }
});

it("never clips a large rule, and caps combined complete content", async () => {
  const files = [md("alpha", "first", "1".repeat(10_000)), md("beta", "second", "2".repeat(10_000)),
    md("huge", "oversize", "3".repeat(16_385)), md("small")];
  const ids = await install(files);
  await save(ids);
  const result = await auto.selectAutoSkills("alpha beta huge small");
  expect(result.map(item => item.text)).toEqual([files[0].text, files[3].text]);
  expect(await names("@huge")).toEqual([]);
  expect(policy.readAutoSkill(db, ids[2])?.text).toBe(files[2].text);
});
