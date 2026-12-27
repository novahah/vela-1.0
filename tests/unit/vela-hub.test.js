import { describe, expect, it } from "vitest";
import { buildCards, normalizeSearch, webApps } from "@/app/(dashboard)/dashboard/providers/catalogView.js";
import { AI_PROVIDERS } from "@/shared/constants/providers.js";
import { isVelaProvider } from "@/shared/constants/velaCatalog.js";
import { existsSync } from "node:fs";
import { getProviderIconSrc } from "@/shared/utils/providerIcon.js";

const cards = buildCards(AI_PROVIDERS, [], []);
describe("Vela 1.0 — connection catalogue", () => {
  it("exposes four distinct official web apps without any connection", () => {
    expect(webApps.map(w => new URL(w.url).hostname)).toEqual(["chatgpt.com", "gemini.google.com", "claude.ai", "chat.deepseek.com"]);
    for (const w of webApps) expect(new URL(w.url).protocol).toBe("https:");
  });
  it("does not require typing accents", () => expect(normalizeSearch(" Đã CẤU hình ")).toBe("da cau hinh"));
  it("includes OpenCode without treating it as a tested connection", () => {
    expect(cards.find(c => c.info.id === "opencode").state).toBe("open");
    expect(cards.some(c => ["google-ai-plan", "clinepass", "opencode-go", "qoder-cn", "codebuddy-cn"].includes(c.info.id))).toBe(false);
  });
  it.each(cards.map(c => [c.info.id,c.info.name]))("lists %s with a name, logo and correct state", (id, name) => {
    expect(isVelaProvider(id)).toBe(true);
    expect(name).toBeTruthy();
    expect(existsSync(new URL(`../../public${getProviderIconSrc(id)}`, import.meta.url))).toBe(true);
    const status = (testStatus, isActive) => buildCards(AI_PROVIDERS, [], [{provider:id, testStatus, isActive}])[0].state;
    expect(status("success", true)).toBe("ok");
    expect(status("expired", true)).toBe("error");
    expect(status("active", false)).toBe("off");
  });
  it("keeps user-defined endpoints and does not mutate records", () => {
    const node = Object.freeze({ id:"custom-sample", prefix:"xyz", type:"openai-compatible", name:"Trợ lý riêng" });
    const account = Object.freeze({provider:node.id, isActive:true, testStatus:"active"});
    const [c] = buildCards(AI_PROVIDERS, [node], [account]);
    expect(c.state).toBe("ok");
    expect(c.info.alias).toBe("xyz");
    expect(c.search).toContain("tro ly rieng");
  });
});
