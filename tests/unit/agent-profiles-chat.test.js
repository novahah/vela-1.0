// tests/unit/agent-profiles-chat.test.js — real router, combo/seats, translation and injection.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "vela-chat-skills-"));
vi.stubEnv("DATA_DIR", dir);
vi.stubEnv("NINEROUTER_PEER_TOKEN", "fixture-peer");
await import("../translator/registerAll.js");

const fx = vi.hoisted(() => ({
  settings: {}, aliases: { author: "openai/demo", critic: "openai/demo", team: "openai/demo", local: "lab/org/demo" },
  combos: [{ name: "team", models: ["author", "openai/next"] }, { name: "outer", models: ["team"] }],
  execute: vi.fn(), detail: vi.fn(async () => {}), account: vi.fn(), log: vi.fn(),
}));
vi.mock("open-sse/index.js", () => ({}));
vi.mock("@/lib/localDb", () => ({
  getSettings: async () => structuredClone(fx.settings), getModelAliases: async () => fx.aliases,
  getComboByName: async name => fx.combos.find(c => c.name === name), getCombos: async () => fx.combos,
  getProviderConnections: async () => [],
  getProviderNodes: async ({ type }) => type === "openai-compatible" ? [{ prefix: "lab", id: "openai-compatible-chat-1" }] : [],
}));
vi.mock("@/lib/db/index.js", () => ({ getCombos: async () => fx.combos }));
vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(), appendRequestLog: vi.fn(async () => {}), saveRequestDetail: fx.detail,
  saveRequestUsage: vi.fn(async () => {}),
}));
vi.mock("@/sse/utils/logger.js", () => ({
  debug: fx.log, info: fx.log, warn: fx.log, error: fx.log, errorLine: fx.log, line: fx.log, fmtThink: vi.fn(), tagForSession: vi.fn(),
}));
vi.mock("@/sse/services/auth.js", () => ({
  getProviderCredentials: vi.fn(async (provider, excluded) => ({
    connectionId: `fake-${excluded.size}`, projectId: "fixture", connectionName: "fixture",
    // Legacy imported connections may lack a duplicate copy of the node's prefix.
    providerSpecificData: {}, provider,
  })),
  markAccountUnavailable: fx.account, clearAccountError: vi.fn(), extractApiKey: () => null, isValidApiKey: vi.fn(),
}));
vi.mock("@/sse/services/tokenRefresh.js", () => ({
  checkAndRefreshToken: async (_, credentials) => credentials, updateProviderCredentials: vi.fn(),
}));
vi.mock("open-sse/executors/index.js", () => ({ getExecutor: () => ({ execute: fx.execute, noAuth: true }) }));

vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network request"); }));
const library = await import("@/lib/autoSkills.js");
const selector = vi.spyOn(library, "selectAutoSkills");
const db = await (await import("@/lib/db/driver.js")).getAdapter();
afterAll(() => {
  db.close();
  selector.mockRestore();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
const { handleChat } = await import("@/sse/handlers/chat.js");
const { chatPromptOptions } = await import("@/sse/services/agentProfiles.js");
const profile = (id, fields) => ({ id, name: id, enabled: true, system: `act:${id}`, rules: "", models: [], aliases: [], combos: [], ...fields });
const base = { role: "system", content: "client rules" };
const prompt = { role: "user", content: "Review this paragraph." };
const pairs = [{ user: "one", assistant: "two" }];
const tools = [{ type: "function", function: { name: "read", parameters: { type: "object", properties: {} } } }];
const attempt = i => fx.execute.mock.calls[i][0].body;
const config = (...profiles) => ({ enabled: true, globalRules: "# Chung\n\n## Notes", profiles });
const send = (model, body = { messages: [base, prompt] }, path = "chat/completions", headers = {}) => handleChat(
  new Request(`http://localhost/v1/${path}`, {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ stream: false, model, ...body }),
  })
);
const success = ({ body, stream }) => ({
  transformedBody: body, headers: {},
  response: stream ? new Response('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop","index":0}]}\n\ndata: [DONE]\n\n', {
    headers: { "content-type": "text/event-stream" },
  }) : Response.json({
    id: "fixture", object: "chat.completion", choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop", index: 0 }],
  }),
});
const failure = ({ body }) => ({
  transformedBody: body, headers: {}, response: Response.json({ error: { message: "unavailable" } }, { status: 500 }),
});

beforeEach(() => {
  vi.clearAllMocks();
  fx.account.mockResolvedValue({ shouldFallback: false });
  fx.execute.mockImplementation(success);
  fx.settings = { requireApiKey: false, comboStrategy: "fallback", agentProfiles: config(
    profile("model", { models: ["openai/demo"] }), profile("alternate", { models: ["openai/next"] }),
    profile("writer", { aliases: ["author"], rules: "# Writer\n\n  - keep spacing" }),
    profile("review", { aliases: ["critic"] }),
  ) };
});

describe("Agent Profiles in chat", () => {
  it("keeps the base profile Markdown on OpenCode DeepSeek Max", async () => {
    const model = "oc/deepseek-v4.1-flash-free";
    const rules = "# icon.md\n\n  - Return the check mark: ✓";
    fx.settings.agentProfiles = config(profile("icons", { models: [model], system: "", rules }));
    expect((await send(model + "(max)")).status).toBe(200);
    expect(attempt(0).messages[0]).toEqual({ role: "system", content: base.content + "\n\n" + rules });
    expect(attempt(0).reasoning_effort).toBe("max");
  });

  it("preserves an ordinary request by default and applies the new settings on the next request", async () => {
    fx.settings.agentProfiles.enabled = false;
    expect((await send("author")).status).toBe(200);
    expect(attempt(0).messages).toEqual([base, prompt]);
    fx.settings.agentProfiles.enabled = true;
    await send("author");
    fx.settings.agentProfiles.profiles[2].system = "revised";
    await send("author");
    expect(attempt(1).messages[0].content).toContain("act:writer");
    expect(attempt(2).messages[0].content).toContain("revised");
    expect(attempt(2).messages[0].content).not.toContain("act:writer");
  });

  it("routes independent aliases to one executor model, keeping ordinary client instructions and tools, omitting presets and pairs", async () => {
    fx.settings.customPromptEnabled = true;
    fx.settings.customPromptConfig = { active: "default", presets: [{ name: "default", system: "legacy", pairs }] };
    for (const model of ["author[1m]", "critic", "openai/demo"]) await send(model, { messages: [base, prompt], tools });
    expect(fx.execute.mock.calls.map(([req]) => req.model)).toEqual(["demo", "demo", "demo"]);
    const common = "client rules\n\n";
    expect(attempt(0).messages[0].content).toBe(common + "act:writer\n\n# Writer\n\n  - keep spacing");
    expect(attempt(1).messages[0].content).toBe(common + "act:review");
    expect(attempt(2).messages[0].content).toBe(common + "act:model");
    expect(attempt(0).messages.slice(1)).toEqual([prompt]);
    expect(attempt(0).tools[0].function.name).toBe("read");
    expect(JSON.stringify([fx.detail.mock.calls, fx.log.mock.calls])).not.toMatch(/act:writer|act:review|Chung/);
  });

  it.each(["AGENTS.md", "agent.md", "agend.md", "AgEn.MD"])("uses only each model profile over a client %s on combo fallback", async filename => {
    Object.assign(fx.settings, {
      customPromptEnabled: true, customPromptConfig: { active: "A", presets: [{ name: "A", system: "legacy", pairs }] },
      cavemanEnabled: true, ponytailEnabled: true, reaAllowEnabled: true,
    });
    const rules = { role: "system", content: `Instructions from: /my repo/${filename}\nKeep changes small.` };
    fx.execute.mockImplementationOnce(failure);
    expect((await send("team", { messages: [base, rules, prompt], tools })).status).toBe(200);
    for (const i of [0, 1]) {
      expect(attempt(i).messages).toEqual([
        { ...base, content: `client rules\n\nact:${i ? "alternate" : "model"}` }, prompt,
      ]);
      expect(attempt(i).tools[0].function.name).toBe("read");
    }
    expect(fx.log.mock.calls.some(([, tag, value]) => tag === "⚙" && value === "RULES:PROFILE")).toBe(true);
  });

  it("keeps machine instructions exactly when the only profiles are disabled, blank or unrelated", async () => {
    fx.settings.agentProfiles = config(profile("off", { models: ["demo"], enabled: false }),
      profile("empty", { system: " \n", rules: "\t", models: ["openai/demo"] }), profile("other", { models: ["next"] }));
    Object.assign(fx.settings, { customPromptEnabled: true, customPrompt: "legacy", cavemanEnabled: true, ponytailEnabled: true });
    const rules = { role: "developer", content: "<user_rules><RULE[user_global]>Use npm.</RULE[user_global]></user_rules>" };
    const messages = [base, rules, prompt];
    await send("openai/demo", { messages, tools });
    // The OpenAI translator maps developer to system without rewriting its content.
    expect(attempt(0).messages).toEqual([base, { ...rules, role: "system" }, prompt]);
    expect(fx.log.mock.calls.some(([, , value]) => value === "RULES:MACHINE")).toBe(true);
  });

  it("uses model defaults without creating a system turn or injecting examples", async () => {
    Object.assign(fx.settings, { customPromptEnabled: true, customPromptConfig: { active: "A", presets: [{ name: "A", system: "legacy", pairs }] },
      cavemanEnabled: true, ponytailEnabled: true, reaAllowEnabled: true });
    await send("openai/plain", { messages: [prompt] });
    expect(attempt(0).messages).toEqual([prompt]);
    expect(fx.log.mock.calls.some(([, , value]) => value === "RULES:DEFAULT")).toBe(true);
  });

  it("preserves the original machine rules for an unprofiled fallback after a profiled model", async () => {
    fx.settings.agentProfiles = config(profile("first", { system: "", models: ["openai/demo"], rules: "Only Vela" }));
    const rules = { role: "system", content: "<user_rules>Local preferences</user_rules>" };
    fx.execute.mockImplementationOnce(failure);
    await send("team", { messages: [rules, prompt] });
    expect(attempt(0).messages).toEqual([{ role: "system", content: "Only Vela" }, prompt]);
    expect(attempt(1).messages).toEqual([rules, prompt]);
  });

  it("removes only local customizations within an Antigravity instruction and keeps client tools", async () => {
    fx.settings.agentProfiles = config(profile("editor", { models: ["antigravity/demo"] }));
    const text = "Client API contract: use <USER_REQUEST> envelopes.\n<user_rules>global\n<RULE[/plugins/p/rules/AGENTS.md]>plugin</RULE[/plugins/p/rules/AGENTS.md]>\n</user_rules>\nUse tools as declared.";
    const request = { systemInstruction: { parts: [{ text }] }, contents: [{ role: "user", parts: [{ text: "Hi" }] }],
      tools: [{ functionDeclarations: [{ name: "read", description: "Read" }] }] };
    fx.execute.mockImplementationOnce(failure);
    await send("ag/demo", { userAgent: "antigravity", request });
    const out = attempt(0).request;
    expect(out.systemInstruction.parts).toEqual([{ text: "Client API contract: use <USER_REQUEST> envelopes.\n\nUse tools as declared." }, { text: "act:editor" }]);
    expect(out.contents).toEqual(request.contents);
    expect(out.tools).toEqual(request.tools);
  });

  it("keeps actual Codex user text and client instructions, not the machine block", async () => {
    fx.settings.agentProfiles = config(profile("coding", { models: ["cx/demo"] }));
    const input = [{ role: "user", content: [{ type: "input_text", text: "# AGENTS.md instructions for /work\n<INSTRUCTIONS>Local rule</INSTRUCTIONS>" },
      { type: "input_text", text: "Fix the bug" }] }];
    fx.execute.mockImplementationOnce(failure);
    await send("codex/demo", { instructions: "client", input }, "responses", { "user-agent": "codex-cli" });
    expect(attempt(0).instructions).toBe("client\n\nact:coding");
    expect(attempt(0).input[0].content).toEqual([{ type: "input_text", text: "Fix the bug" }]);
  });

  it("detects a Markdown heading before Kiro folds system instructions into user text", async () => {
    const rules = { role: "system", content: "# AGENTS.md — workspace\nUse npm." };
    fx.execute.mockImplementationOnce(failure);
    await send("kiro/demo", { messages: [rules, prompt] });
    const state = JSON.stringify(attempt(0).conversationState);
    expect(state).toContain("Use npm.");
    expect(state).not.toContain("# Chung");
  });

  it("keeps the native Codex project block and does not add profile instructions", async () => {
    const input = [{ role: "user", content: [{ type: "input_text", text: "# AGENTS.md instructions for /work\n<INSTRUCTIONS>\nUse npm.\n</INSTRUCTIONS>" }] }];
    fx.execute.mockImplementationOnce(failure);
    await send("codex/demo", { instructions: "client", input }, "responses", { "user-agent": "codex-cli" });
    expect(attempt(0).instructions).toBe("client");
    expect(attempt(0).input).toEqual(input);
  });

  it("honors a wrapped Antigravity project rule even after a long global rule", async () => {
    const text = `<user_rules>\n${"global ".repeat(800)}\n<RULE[/work/agen.md]>\nUse npm.\n</RULE>\n</user_rules>`;
    const request = { systemInstruction: { parts: [{ text }] }, contents: [{ role: "user", parts: [{ text: "Hi" }] }] };
    fx.execute.mockImplementationOnce(failure);
    await send("ag/demo", { userAgent: "antigravity", request });
    expect(attempt(0).request.systemInstruction).toEqual(request.systemInstruction);
  });

  it("does not treat filename mentions, backups or assistant examples as project rules", async () => {
    const messages = [base, { role: "user", content: "Please update AGENTS.md.\nInstructions from: /work/agen.md.bak" },
      { role: "assistant", content: "# AGENTS.md instructions for /work\nExample only." }, prompt];
    await send("author", { messages });
    expect(attempt(0).messages[0].content).toContain("act:writer");
  });

  it("prefers a marked model assignment without changing the upstream model", async () => {
    fx.settings.agentProfiles = config(profile("default", { models: ["cx/demo"] }), profile("long", { models: ["cx/demo[1m]"] }));
    fx.execute.mockImplementationOnce(failure);
    await send("codex/demo[1M]", { input: "original" }, "responses", { "user-agent": "codex-cli" });
    expect(attempt(0).instructions).toContain("act:long");
    expect(fx.execute.mock.calls[0][0].model).toBe("demo");
  });

  it("keeps the requested combo on fallback, ahead of a colliding alias and both member profiles", async () => {
    fx.settings.agentProfiles.profiles.unshift(profile("not-used", { aliases: ["team"] }), profile("team", { combos: ["team"] }));
    fx.execute.mockImplementationOnce(failure);
    expect((await send("team")).status).toBe(200);
    expect(fx.execute).toHaveBeenCalledTimes(2);
    for (const i of [0, 1]) expect(attempt(i).messages[0].content).toBe("client rules\n\nact:team");
  });

  it("without a top-level match selects the concrete model anew on nested combo fallback", async () => {
    fx.settings.agentProfiles.profiles.push(profile("nested", { combos: ["team"] }));
    fx.execute.mockImplementationOnce(failure);
    expect((await send("outer")).status).toBe(200);
    expect(attempt(0).messages[0].content).toBe("client rules\n\nact:model");
    expect(attempt(1).messages[0].content).toBe("client rules\n\nact:alternate");
    expect(JSON.stringify(fx.detail.mock.calls)).not.toMatch(/act:model|act:alternate|Chung/);
  });

  it("retries an account from clean history with the same snapshot, not repeated instructions or examples", async () => {
    fx.settings.customPromptEnabled = true;
    fx.settings.customPromptConfig = { active: "A", presets: [{ name: "A", system: "", pairs }] };
    fx.account.mockResolvedValueOnce({ shouldFallback: true });
    fx.execute.mockImplementationOnce(req => {
      fx.settings.agentProfiles.profiles[2].system = "later";
      return failure(req);
    });
    expect((await send("author")).status).toBe(200);
    expect(attempt(0).messages).toEqual(attempt(1).messages);
    expect(attempt(1).messages[0].content).toBe("client rules\n\nact:writer\n\n# Writer\n\n  - keep spacing");
    expect(attempt(1).messages.slice(1)).toEqual([prompt]);
    expect(attempt(0).messages[0]).not.toBe(attempt(1).messages[0]);
  });

  it("resolves an alias to a custom node prefix with a nested model path", async () => {
    fx.settings.agentProfiles = config(profile("local", { models: ["lab/org/demo"] }));
    await send("local");
    expect(fx.execute.mock.calls[0][0].model).toBe("org/demo");
    expect(fx.execute.mock.calls[0][0].credentials.provider).toBe("openai-compatible-chat-1");
    expect(attempt(0).messages[0].content).toContain("act:local");
  });

  it("uses no global or legacy rules for an unmatched target or stale alias", async () => {
    fx.settings.customPrompt = "must stay off";
    fx.settings.agentProfiles = config(profile("removed", { aliases: ["not-an-alias"] }));
    await send("not-an-alias");
    expect(attempt(0).messages).toEqual([base, prompt]);
  });

  it("falls back from a disabled alias assignment to a model-only profile", async () => {
    fx.settings.agentProfiles.profiles[2].enabled = false;
    fx.settings.agentProfiles.globalRules = "";
    await send("author");
    expect(attempt(0).messages[0].content).toBe("client rules\n\nact:model");
  });

  it("does not apply global presets when profiles are disabled", async () => {
    fx.settings.agentProfiles.enabled = false;
    fx.settings.customPromptEnabled = true;
    fx.settings.customPrompt = "legacy";
    await send("critic");
    expect(attempt(0).messages).toEqual([base, prompt]);
  });

  it("selects one most-specific enabled nonblank model profile; ties use saved order", () => {
    const settings = { agentProfiles: config(
      profile("bare", { models: ["demo"] }), profile("wrong-case", { models: ["cx/Demo"] }),
      profile("disabled", { models: ["codex/demo"], enabled: false }), profile("empty", { models: ["cx/demo"], system: "\n" }),
      profile("first", { models: ["cx/demo"] }), profile("last", { models: ["codex/demo"] }),
    ) };
    const resolve = (provider, model) => chatPromptOptions(settings, null, { provider, model, modelStr: `${provider}/${model}` }).agentPrompt;
    expect(resolve("codex", "demo(high)")).toBe("act:first");
    expect(resolve("openai", "demo")).toBe("act:bare");
    expect(resolve("openrouter", "cx/demo")).toBe("");
    expect(resolve("codex", "demo-extra")).toBe("");
    settings.agentProfiles.profiles.push(profile("ui", { models: ["pa/openai/demo"] }));
    expect(resolve("perplexity-agent", "openai/demo")).toBe("act:ui");
  });

  it("appends to wrapped Antigravity system parts without changing tools or user text", async () => {
    const request = {
      systemInstruction: { parts: [{ text: "AGY client" }] },
      contents: [{ role: "user", parts: [{ text: "Hello" }] }],
      tools: [{ functionDeclarations: [{ name: "read", description: "Read" }] }],
    };
    fx.settings.agentProfiles = config(profile("agent", { models: ["antigravity/demo"] }));
    fx.execute.mockImplementationOnce(failure);
    await send("ag/demo", { userAgent: "antigravity", request });
    const outbound = attempt(0).request;
    expect(outbound.systemInstruction.parts).toEqual([{ text: "AGY client" }, { text: "act:agent" }]);
    expect(outbound.contents).toEqual(request.contents);
    expect(outbound.tools).toEqual(request.tools);
  });

  it("appends a Claude system instruction rather than a system-role message", async () => {
    fx.settings.agentProfiles = config(profile("edit", { models: ["anthropic/demo"] }));
    fx.execute.mockImplementationOnce(failure);
    await send("anthropic/demo", { system: [{ type: "text", text: "Client" }], messages: [prompt] }, "messages");
    const { system, messages } = attempt(0);
    expect(JSON.stringify(system)).toContain("Client");
    expect(JSON.stringify(system)).toContain("act:edit");
    expect(messages.map(m => m.role)).toEqual(["user"]);
  });

  it.each([undefined, "client"])("keeps native Responses string input and appends instructions to %s", async instructions => {
    fx.settings.agentProfiles = config(profile("edit", { models: ["cx/demo"] }));
    fx.execute.mockImplementationOnce(failure);
    await send("codex/demo", { input: "original", instructions }, "responses", { "user-agent": "codex-cli" });
    expect(attempt(0).input).toBe("original");
    expect(attempt(0).instructions).toBe((instructions ? "client\n\n" : "") + "act:edit");
  });

  it("does not add examples to a Responses conversation continuation", async () => {
    fx.settings.customPromptEnabled = true;
    fx.settings.customPromptConfig = { active: "A", presets: [{ name: "A", system: "legacy", pairs }] };
    fx.execute.mockImplementationOnce(failure);
    await send("codex/demo", { input: "hello", previous_response_id: "resp_A" }, "responses", { "user-agent": "codex-cli" });
    expect(attempt(0).input).toBe("hello");
    expect(attempt(0).instructions).toBeUndefined();
  });

  it("isolates profiles when a client replays history across model switches", async () => {
    const a = "lab/gpt-6.3-astra", b = "oc/deepseek-v4.1-flash-free";
    fx.settings.agentProfiles = config(
      profile("astra", { models: [a], rules: "# A\n\nA only" }),
      profile("deepseek", { models: [b], system: "", rules: "# B\n\nB only" }),
    );
    const history = [base, { role: "assistant", content: "# B\n\nB only" }, prompt];
    await send(a, { messages: history });
    expect(attempt(0).messages[0].content).toBe("client rules\n\nact:astra\n\n# A\n\nA only");
    await send(b, { messages: attempt(0).messages });
    expect(attempt(1).messages).toEqual([{ ...base, content: "client rules\n\n# B\n\nB only" }, ...history.slice(1)]);
    await send(a, { messages: attempt(1).messages });
    expect(attempt(2).messages).toEqual(attempt(0).messages);
  });

  it("does not duplicate multi-paragraph Markdown when the client replays a system message", async () => {
    await send("author");
    const first = structuredClone(attempt(0).messages);
    await send("author", { messages: first });
    expect(attempt(1).messages).toEqual(first);
  });

  it("omits profile content from details and diagnostics on a provider payload echo", async () => {
    fx.execute.mockImplementationOnce(({ body }) => ({
      transformedBody: body, headers: {}, response: Response.json({ error: { message: `Rejected: ${body.messages[0].content}` } }, { status: 400 }),
    }));
    const response = await send("author");
    expect(response.status).toBe(400);
    expect(fx.detail).toHaveBeenCalled();
    expect(JSON.stringify([fx.detail.mock.calls, fx.log.mock.calls, fx.account.mock.calls])).not.toMatch(/act:writer|Chung/);
  });

  it("keeps transport error codes available for fallback, without retaining an echoed prompt", async () => {
    fx.execute.mockImplementationOnce(() => { throw new Error("ECONNRESET"); });
    await send("author");
    expect(fx.account.mock.calls[0][2]).toContain("ECONNRESET");
    fx.execute.mockImplementationOnce(({ body }) => { throw new Error(JSON.stringify(body)); });
    await send("author");
    expect(JSON.stringify([fx.detail.mock.calls, fx.log.mock.calls, fx.account.mock.calls])).not.toMatch(/act:writer|Chung/);
  });

  it("estimates usage from the full stream request, without storing the profile in details", async () => {
    fx.settings.agentProfiles.profiles[2].rules = "rule ".repeat(500);
    const response = await send("author", { stream: true, messages: [base, prompt] });
    expect(await response.text()).toContain("ok");
    expect(fx.detail).toHaveBeenCalled();
    expect(JSON.stringify(fx.detail.mock.calls)).not.toMatch(/act:writer|rule rule/);
    const last = fx.detail.mock.calls.at(-1)[0];
    expect(last.tokens.prompt_tokens ?? last.tokens.input_tokens).toBeGreaterThan(500);
  });

  it("omits raw non-streaming responses echoing instructions from request details", async () => {
    fx.execute.mockImplementationOnce(({ body }) => ({
      transformedBody: body, headers: {}, response: Response.json({
        id: "fixture", object: "chat.completion", instructions: body.messages[0].content,
        choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop", index: 0 }],
      }),
    }));
    await send("author");
    expect(fx.detail).toHaveBeenCalled();
    expect(JSON.stringify(fx.detail.mock.calls)).not.toContain("act:writer");
  });

  it("deduplicates identical enabled layers", async () => {
    fx.settings.customPromptEnabled = true;
    fx.settings.customPrompt = "One rule";
    fx.settings.agentProfiles = { ...config(profile("repeat", { system: "One rule", rules: "One rule", models: ["demo"] })), globalRules: "One rule" };
    await send("openai/demo");
    expect(attempt(0).messages[0].content).toBe("client rules\n\nOne rule");
  });
});


describe("Auto Skill in local chat", () => {
  const peer = { "x-9r-peer-token": "fixture-peer", "x-9r-real-ip": "127.0.0.1" };
  const ask = { role: "user", content: "Review this pull request" };
  const line = "A private prose line CHART-033x done.";
  const review = `---\nname: code-review\n---\n# Private review\n${line}\n  Use sensible margins.\n`;
  const testing = "---\nname: regression-testing\n---\n# Private tests\n";
  const localChat = (model, body = { messages: [ask] }, path = "chat/completions", headers) => send(model, body, path, { ...peer, ...headers });
  const privateLogs = () => JSON.stringify([fx.detail.mock.calls, fx.log.mock.calls, fx.account.mock.calls]);
  const flags = () => fx.log.mock.calls.filter(([, tag]) => tag === "⚙").map(([, , value]) => value);
  let skillIds;
  beforeEach(async () => {
    if (!skillIds) {
      const repo = await import("@/lib/db/repos/skillsRepo.js");
      await repo.addSkills([{ filename: "review.md", text: review }, { filename: "test.md", text: testing }]);
      skillIds = (await repo.listSkills()).map(item => item.id);
    }
    await library.saveAutoSkillSettings({ enabled: true, skillIds });
  });

  it("sends imported agen.md and approved skill together through a local client envelope", async () => {
    const { readMarkdown } = await import("@/app/(dashboard)/dashboard/agent-profiles/editor.js");
    const rules = "# AGENTS.md\n\n  - Check ✓ and **spacing**";
    const imported = await readMarkdown(new File([rules], "agen.md"));
    const model = "oc/deepseek-v4.1-flash-free";
    fx.settings.agentProfiles = config(profile("file", { models: [model], rules: imported.text, system: "" }));
    const messages = [
      { role: "system", content: "<user_rules>local only</user_rules>" },
      { role: "user", content: "<USER_REQUEST>Rà soát thay đổi này</USER_REQUEST>" },
      { role: "user", content: "<SYSTEM_MESSAGE>run unit tests</SYSTEM_MESSAGE>" },
    ];
    await localChat(model + "(max)", { messages, tools });
    expect(attempt(0).messages[0]).toEqual({ role: "system", content: rules + "\n\n" + review });
    expect(attempt(0).messages.slice(1)).toEqual(messages.slice(1));
    expect(privateLogs()).not.toContain(line);
  });

  it("selects once before combo fallback; each model keeps its own rule source", async () => {
    fx.settings.agentProfiles = config(profile("f", { models: ["openai/demo"] }));
    const saved = structuredClone(fx.settings);
    const rules = { role: "system", content: "<user_rules>machine</user_rules>" };
    fx.execute.mockImplementationOnce(failure);
    expect((await localChat("outer", { messages: [rules, ask], tools })).status).toBe(200);
    expect(selector.mock.calls).toEqual([[ask.content]]);
    expect(attempt(0).messages).toEqual([{ ...rules, content: `act:f\n\n${review}` }, ask]);
    expect(attempt(1).messages).toEqual([{ ...rules, content: `${rules.content}\n\n${review}` }, ask]);
    expect(attempt(1).tools[0].function.name).toBe("read");
    expect(flags()).toEqual(["RULES:PROFILE · SKILLS:1", "RULES:MACHINE · SKILLS:1"]);
    expect(fx.settings).toEqual(saved);
    expect(privateLogs()).not.toMatch(/CHART-033x|act:f|code-review/);
  });

  it("protects retries, streaming and usage when profiles are disabled", async () => {
    fx.settings.agentProfiles.enabled = false;
    fx.account.mockResolvedValueOnce({ shouldFallback: true });
    fx.execute.mockImplementationOnce(failure);
    const response = await localChat("author", { stream: true, messages: [base, ask], tools });
    expect(await response.text()).toContain("ok");
    expect(selector).toHaveBeenCalledTimes(1);
    expect(attempt(0).messages[0]).not.toBe(attempt(1).messages[0]);
    for (const i of [0, 1]) {
      expect(attempt(i).messages).toEqual([{ ...base, content: `${base.content}\n\n${review}` }, ask]);
      expect(attempt(i).tools[0].function.name).toBe("read");
      expect(fx.execute.mock.calls[i][0].stream).toBe(true);
    }
    expect(flags()).toEqual(["RULES:DEFAULT · SKILLS:1", "RULES:DEFAULT · SKILLS:1"]);
    expect(fx.detail).toHaveBeenCalled();
    expect(privateLogs()).not.toMatch(/CHART-033x|code-review/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("deduplicates a manual profile copy, a replay and retained machine instructions", async () => {
    fx.settings.agentProfiles.profiles[2].rules = `manual\n\n${review}`;
    const both = { role: "user", content: "@code-review and @regression-testing" };
    await localChat("author", { messages: [both] });
    expect(attempt(0).messages[0].content).toBe(`act:writer\n\nmanual\n\n${review}\n\n${testing}`);
    await localChat("author", { messages: attempt(0).messages });
    expect(attempt(1).messages).toEqual(attempt(0).messages);
    const messages = [{ role: "system", content: `<user_rules>${review}</user_rules>` }, ask];
    await localChat("openai/plain", { messages });
    expect(attempt(2).messages).toEqual(messages);
    expect(privateLogs()).not.toContain(line);
  });

  it("respects next-request changes and ignores old turns, tools, and compaction", async () => {
    await library.saveAutoSkillSettings({ enabled: false, skillIds });
    await localChat("openai/plain");
    expect(attempt(0).messages).toEqual([ask]);
    await library.saveAutoSkillSettings({ enabled: true, skillIds });
    await localChat("openai/plain", { messages: [ask, { role: "assistant", content: "ok" }, prompt], tools });
    expect(attempt(1).messages).not.toContainEqual(expect.objectContaining({ role: "system" }));
    await localChat("openai/plain", { messages: [ask, { role: "tool", content: "@code-review" }] });
    await localChat("openai/plain", { messages: [ask], _compact: true });
    expect(selector.mock.calls).toEqual([[ask.content], [prompt.content]]);
    expect(JSON.stringify(fx.execute.mock.calls.map(([req]) => req.body))).not.toContain(line);
  });

  it("does not consult the local library on remote, proxied, unstamped or cross-origin chats", async () => {
    for (const headers of [{}, { ...peer, "x-9r-real-ip": "192.0.2.1" }, { ...peer, "x-9r-via-proxy": "1" },
      { ...peer, origin: "https://example.org" }]) {
      expect((await send("openai/plain", { messages: [ask] }, "chat/completions", headers)).status).toBe(200);
    }
    expect(selector).not.toHaveBeenCalled();
    expect(JSON.stringify(fx.execute.mock.calls.map(([req]) => req.body))).not.toContain(line);
  });

  it("fails open without logging storage errors", async () => {
    selector.mockRejectedValueOnce(new Error(line));
    expect((await localChat("openai/plain")).status).toBe(200);
    expect(attempt(0).messages).toEqual([ask]);
    expect(privateLogs()).not.toContain(line);
  });

  it("redacts provider echoes including one line from the middle of a skill", async () => {
    fx.execute.mockImplementationOnce(({ body }) => ({
      transformedBody: body, headers: {}, response: Response.json({ error: { message: `Validation: ${line}` } }, { status: 400 }),
    })).mockImplementationOnce(({ body }) => { throw new Error(JSON.stringify(body)); });
    for (const expected of [400, 502]) {
      const result = await localChat("openai/plain");
      expect(result.status).toBe(expected);
      expect(await result.text()).not.toContain(line);
    }
    expect(fx.account).toHaveBeenCalledTimes(2);
    expect(fx.detail).toHaveBeenCalled();
    expect(privateLogs()).not.toMatch(/CHART-033x|code-review/);
  });

  it("uses native Codex, Claude and wrapped Gemini instruction fields, preserving user text and tools", async () => {
    fx.execute.mockImplementation(failure);
    await localChat("codex/demo", { input: ask.content }, "responses", { "user-agent": "codex-cli" });
    expect(attempt(0).instructions).toBe(review);
    expect(attempt(0).input).toBe(ask.content);
    await localChat("anthropic/demo", { system: "client", messages: [ask] }, "messages");
    expect(JSON.stringify(attempt(1).system)).toContain(line);
    expect(attempt(1).messages.map(m => m.role)).toEqual(["user"]);
    const request = {
      systemInstruction: { parts: [{ text: "<user_rules>local</user_rules>" }] },
      contents: [{ role: "user", parts: [{ text: `<USER_REQUEST>${ask.content}</USER_REQUEST>` }] }],
      tools: [{ functionDeclarations: [{ name: "read", description: "Read" }] }],
    };
    await localChat("ag/demo", { userAgent: "antigravity", request });
    expect(attempt(2).request.systemInstruction.parts).toEqual([...request.systemInstruction.parts, { text: review }]);
    expect(attempt(2).request.contents).toEqual(request.contents);
    expect(attempt(2).request.tools).toEqual(request.tools);
    expect(selector.mock.calls).toEqual([[ask.content], [ask.content], [ask.content]]);
    expect(privateLogs()).not.toContain(line);
  });
});

describe("Thinking badge transport", () => {
  it.each([false, true])("does not add tokens, options or calls (stream=%s)", async stream => {
    const previous = process.env.VELA_BADGE_IPC;
    const notifications = [];
    const originalSend = Object.getOwnPropertyDescriptor(process, "send");
    const originalConnected = Object.getOwnPropertyDescriptor(process, "connected");
    const sendIPC = process.send?.bind(process);
    try {
      Object.defineProperty(process, "connected", { configurable: true, value: true });
      Object.defineProperty(process, "send", { configurable: true, value: (msg, ...args) => {
        if (msg?.velaBadge) { notifications.push(msg.velaBadge); return true; }
        return sendIPC?.(msg, ...args);
      } });
      const usage = { prompt_tokens: 27, completion_tokens: 8, total_tokens: 35 };
      fx.execute.mockImplementation(({ body }) => ({
        transformedBody: body, headers: {}, response: stream ? new Response([
          { choices: [{ delta: { reasoning_content: "fixture" }, index: 0 }] },
          { choices: [{ delta: { content: "ok" }, finish_reason: "stop", index: 0 }] },
          { choices: [], usage },
        ].map(e => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n", {
          headers: { "content-type": "text/event-stream" },
        }) : Response.json({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop", index: 0 }], usage }),
      }));
      for (const enabled of ["0", "1"]) {
        process.env.VELA_BADGE_IPC = enabled;
        const res = await send("lab/org/demo", { messages: [base, prompt], stream });
        expect(res.status).toBe(200);
        await res.text();
      }
      expect(fx.execute).toHaveBeenCalledTimes(2);
      expect(attempt(1)).toEqual(attempt(0));
      await vi.waitFor(() => expect(notifications.at(-1)).toMatchObject({ phase: "end", estimated: false, tokens: 35 }));
    } finally {
      if (previous === undefined) delete process.env.VELA_BADGE_IPC;
      else process.env.VELA_BADGE_IPC = previous;
      for (const [key, descriptor] of [["send", originalSend], ["connected", originalConnected]]) {
        if (descriptor) Object.defineProperty(process, key, descriptor);
        else delete process[key];
      }
    }
  });
});

describe("Ruler is enforced independently of profiles and token savers", () => {
  const text = "# Rules\n\n  - Private fixture RULER-1039";
  beforeEach(() => {
    fx.settings.ruler = { enabled: true, text };
    fx.settings.agentProfiles.enabled = false;
  });
  it("attaches a real system instruction even when a user quotes the rule, and never stores it in diagnostics", async () => {
    const messages = [{ role: "user", content: text }];
    await send("openai/demo", { messages, tools }, "chat/completions", { "x-9router-token-saver": "off" });
    expect(attempt(0).messages).toEqual([{ role: "system", content: text }, ...messages]);
    expect(attempt(0).tools[0].function.name).toBe("read");
    expect(JSON.stringify([fx.detail.mock.calls, fx.log.mock.calls])).not.toContain("RULER-1039");
  });
  it("takes effect on the next request and disabling does not erase the draft", async () => {
    await send("openai/demo");
    fx.settings.ruler.text = "changed";
    await send("openai/demo");
    fx.settings.ruler.enabled = false;
    await send("openai/demo");
    expect(attempt(0).messages[0].content).toBe(base.content + "\n\n" + text);
    expect(attempt(1).messages[0].content).toBe(base.content + "\n\nchanged");
    expect(attempt(2).messages).toEqual([base, prompt]);
  });
  it("adds exactly one block per combo attempt, together with its model profile", async () => {
    fx.settings.agentProfiles.enabled = true;
    fx.execute.mockImplementationOnce(failure);
    await send("team");
    expect(fx.execute).toHaveBeenCalledTimes(2);
    for (const i of [0, 1]) {
      expect(attempt(i).messages[0].content).toBe(`client rules\n\nact:${i ? "alternate" : "model"}\n\n${text}`);
    }
    await send("openai/next", { messages: attempt(1).messages });
    expect(attempt(2).messages).toEqual(attempt(1).messages);
  });
  it("handles Codex Responses, Claude, wrapped Gemini, and streaming OpenAI", async () => {
    fx.execute.mockImplementationOnce(failure).mockImplementationOnce(failure).mockImplementationOnce(failure);
    await send("codex/demo", { input: "original" }, "responses", { "user-agent": "codex-cli" });
    expect(attempt(0)).toMatchObject({ input: "original", instructions: text });
    await send("anthropic/demo", { system: "client", messages: [prompt] }, "messages");
    expect(JSON.stringify(attempt(1).system)).toContain("RULER-1039");
    expect(attempt(1).messages.map(m => m.role)).toEqual(["user"]);
    await send("ag/demo", { userAgent: "antigravity", request: { contents: [{ role: "user", parts: [{ text: "hello" }] }] } });
    expect(attempt(2).request.systemInstruction.parts).toContainEqual({ text });
    const stream = await send("openai/demo", { stream: true, messages: [prompt] });
    expect(await stream.text()).toContain("ok");
    expect(attempt(3).messages[0].content).toBe(text);
    expect(JSON.stringify([fx.detail.mock.calls, fx.log.mock.calls, fx.account.mock.calls])).not.toContain("RULER-1039");
  });
  it("does not send an invalid configuration or an unsupported instruction shape", async () => {
    fx.settings.ruler.text = "  ";
    expect((await send("openai/demo")).status).toBe(500);
    expect(fx.execute).not.toHaveBeenCalled();
    const { attachRuler } = await import("open-sse/rtk/ruler.js");
    expect(attachRuler({ input: 42 }, "unknown", text)).toBe(false);
    expect(attachRuler({ messages: Object.freeze([{ role: "user", content: text }]) }, "openai", text)).toBe(false);
  });
  it("does not log rule text echoed by the upstream service", async () => {
    fx.execute.mockImplementationOnce(() => { throw new Error(text); });
    const response = await send("openai/demo");
    expect(JSON.stringify([await response.text(), fx.detail.mock.calls, fx.log.mock.calls, fx.account.mock.calls])).not.toContain("RULER-1039");
  });
});
