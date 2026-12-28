import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { buildCards, splitCards } from "@/app/(dashboard)/dashboard/providers/catalogView.js";
import { nextConnectionName } from "@/shared/utils/bulkAdd.js";
import { unavailableResponse } from "open-sse/utils/error.js";
const source = path => readFileSync(new URL(`../../src/app/(dashboard)/dashboard/${path}`, import.meta.url), "utf8");

describe("Vela 1.0 controls", () => {
  it("keeps existing account panels without promoting a paid-only service", () => {
    const registry = { openai: { id:"openai", name:"Existing" }, opencode:{ id:"opencode", name:"Direct", noAuth:true } };
    expect(buildCards(registry, [], []).map(c=>c.info.id)).toEqual(["opencode"]);
    const cards=buildCards(registry, [{type:"openai-compatible",apiType:"responses",id:"node",name:"Node"}], [{provider:"openai",isActive:false}]);
    const sections=splitCards(cards,{});
    expect(sections.map(x=>x.id)).toEqual(["saved","custom","direct"]);
    expect(sections[0].items[0]).toMatchObject({ state:"off",info:{savedOnly:true} });
    expect(sections[1].items[0].info.protocol).toBe("Responses");
    expect(sections.flatMap(s=>s.items)).toHaveLength(cards.length);
  });
  it("unmounts the whole API-key draft on close and starts fresh per provider", () => {
    // The dialog alone used to unmount, leaving single and bulk credentials in its parent.
    const modal = source("providers/[id]/AddApiKeyModal.js");
    const wrapper = modal.slice(modal.indexOf("export default function"), modal.indexOf("function ApiKeyForm("));
    expect(wrapper).toContain("if (!isOpen || !props.provider) return null;");
    expect(wrapper).toContain("<ApiKeyForm key={props.provider}");
    expect(wrapper).not.toContain("useState(");
    expect(modal).toContain("name: nextConnectionName(providerName || provider, existingNames)");
    expect(nextConnectionName("Local", ["local 1", "Local 3"])).toBe("Local 2");
  });
  it("exposes model panels and imports only reviewed Markdown in the editor", () => {
    const editor=source("agent-profiles/Instructions.js");
    expect(editor).toContain("Xuất .md");
    expect(editor).toContain("Nhập .md");
    expect(editor).toContain('accept=".md,.markdown"');
    expect(editor).toContain("await readMarkdown(file)");
    expect(editor).toContain("window.confirm");
    expect(editor).not.toContain("SkillPicker");
    expect(source("agent-profiles/Profiles.js")).not.toContain("#custom-prompts");
    for(const id of ["provider-models", "provider-settings", "provider-accounts"]) expect(source("providers/[id]/page.js")).toContain(`id="${id}"`);
  });
  it("reports the correct wait for five simultaneous synthetic 429 responses without calling a service", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch",vi.fn());
    try {
      const start = Date.now();
      for (const elapsed of [0, 30000, 59000]) {
        vi.setSystemTime(start+elapsed);
        const reports = await Promise.all(Array.from({length:5}, async (_,i) => {
          const result = unavailableResponse(429,`service-${i}`, start+60000, "Hãy thử lại sau");
          expect(result.status).toBe(429);
          expect(result.headers.get("retry-after")).toBe(String((60000-elapsed)/1000));
          return (await result.json()).error.message;
        }));
        expect(new Set(reports).size).toBe(5);
      }
      expect(fetch).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals();vi.useRealTimers(); }
  });
});
