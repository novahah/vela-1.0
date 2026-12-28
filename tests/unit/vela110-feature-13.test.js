import { describe, expect, it } from "vitest";
import { buildCards, checkResult, filterCatalog, healthSummary } from "@/app/(dashboard)/dashboard/providers/catalogView.js";

const registry = {
  opencode: { id: "opencode", name: "OpenCode Free", noAuth: true, alias: "oc" },
  groq: { id: "groq", name: "Groq" },
  openai: { id: "openai", name: "Saved only" },
  hidden: { id: "hidden", name: "Hidden", hidden: true },
};
const node = Object.freeze({ id: "local", name: "Trợ lý riêng", prefix: " CW ", type: "anthropic-compatible" });
const saved = (testStatus, provider = "groq", isActive = true) => Object.freeze({ provider, testStatus, isActive });
const find = (cards, group, query = "") => filterCatalog(cards, query, group).filtered.map(c => c.info.id);

describe("Vela 1.1.0 — saved connection health", () => {
  it.each([
    [["success", "active"], "ok", 2, 0, 0],
    [["unknown", undefined, "untested"], "pending", 0, 0, 3],
    [["error", "expired", "unavailable"], "error", 0, 3, 0],
    [["success", "expired"], "partial", 1, 1, 0],
    [["active", "untested"], "partial", 1, 0, 1],
    [["error", "unknown"], "partial", 0, 1, 1],
  ])("distinguishes %j, ignoring old results from disabled accounts", (statuses, state, good, failed, pending) => {
    const accounts = Object.freeze([...statuses.map(s => saved(s)), saved("active", "groq", false), saved("error", "groq", false)]);
    const [card] = buildCards(registry, [], accounts);
    expect(card.state).toBe(state);
    expect(card.stats).toMatchObject({ total: accounts.length, enabled: statuses.length, good, failed, pending });
    expect(card.accounts).toEqual(accounts);
    expect(find([card], "errors")).toHaveLength(Number(failed > 0));
    expect(find([card], "pending")).toHaveLength(Number(pending > 0));
    expect(find([card], "ok")).toHaveLength(Number(state === "ok"));
  });

  it("counts services once per matching filter and connections once in the summary", () => {
    const cards = buildCards(registry, [node], [saved("active"), saved("unknown"), saved("expired"),
      saved("success", node.id), saved("error", "openai", false), saved("error", "hidden")]);
    expect(healthSummary(cards)).toEqual({ total: 5, enabled: 4, good: 2, failed: 1, pending: 1 });
    expect(find(cards, "active").sort()).toEqual(["groq", "local"]);
    expect(find(cards, "off")).toEqual(["openai"]);
    expect(find(cards, "all", "hoat dong tot")).toEqual([node.id]);
    expect(find(cards, "free")).not.toContain("openai");
    const { filtered, filters } = filterCatalog(cards, "hỗn hợp", "partial");
    expect(filtered).toHaveLength(1);
    expect(filtered[0].label).toBe("1 tốt · 1 lỗi · 1 chưa kiểm tra");
    expect(filters.find(f => f.id === "all").count).toBe(1);
    expect(healthSummary(filtered)).toEqual({ total: 3, enabled: 3, good: 1, failed: 1, pending: 1 });
  });

  it("does not count keyless access or web links as active accounts, nor equate an API result with Infinite", () => {
    const cards = buildCards(registry, [], []);
    expect(cards.map(c => c.info.id).sort()).toEqual(["groq", "opencode"]);
    expect(find(cards, "active")).toEqual([]);
    expect(find(cards, "direct")).toEqual(["opencode"]);
    expect(find(cards, "new")).toEqual(["groq"]);
    expect(cards.find(c => c.info.noAuth)).toMatchObject({ state: "open", label: expect.stringContaining("Chưa kiểm tra") });
    expect(buildCards(registry, [], [saved("unknown", "opencode")])[0].state).toBe("pending");
    const [card] = buildCards(registry, [], [saved("active", "opencode")]);
    expect(card).toMatchObject({ state: "ok", separateService: "OpenCode Infinite" });
    expect(find([card], "all", " Inf   Open-Code ")).toEqual(["opencode"]);
  });

  it("matches public Web names, prefixes, API formats and Vietnamese status in any order", () => {
    const cards = buildCards(registry, [node], [saved("unknown", node.id)]);
    expect(find(cards, "all", "chua kiem tra CLAUDE CODE")).toEqual([node.id]);
    expect(find(cards, "custom", "messages tro_ly cw")).toEqual([node.id]);
    expect(cards[0]).toMatchObject({ separateService: "Claude Web", webPrefix: "cw" });
    expect(filterCatalog(cards, "cw", "all").sites.map(w => w.name)).toEqual(["Claude"]);
    expect(filterCatalog(cards, "web chat gpt", "all").sites.map(w => w.name)).toEqual(["ChatGPT"]);
    expect(filterCatalog(cards, "web", "pending").sites).toEqual([]);
  });

  it("keeps private account fields, raw errors and malformed status values out of diagnostics and search", () => {
    const privateText = "fixture-private";
    const [card] = buildCards(registry, [], [{ ...saved(privateText), name: privateText, lastError: privateText }]);
    expect(card.state).toBe("pending");
    expect(find([card], "all", privateText)).toEqual([]);
    expect(card.label).not.toContain(privateText);
    expect(checkResult("Groq", { valid: privateText, statusCode: privateText, latencyMs: privateText, error: privateText }))
      .toEqual({ name: "Groq", valid: false, unavailable: true, statusCode: null, latencyMs: null });
    expect(checkResult("Groq", { valid: false, connectionName: privateText, statusCode: 429, latencyMs: 0 }))
      .toEqual({ name: "Groq", valid: false, unavailable: false, statusCode: 429, latencyMs: 0 });
  });
});
