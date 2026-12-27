import { beforeEach, describe, expect, it, vi } from "vitest";
import { getApiKeys } from "@/lib/db";
import { resolveCliApiKey } from "@/app/api/cli-tools/resolveApiKey.js";

vi.mock("@/lib/db", () => ({ getApiKeys: vi.fn() }));

describe("CLI Tools Apply API key resolution (#4399)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getApiKeys.mockResolvedValue([
      { key: "inactive", isActive: false },
      { key: "first-active", isActive: true },
      { key: "second-active", isActive: true },
    ]);
  });

  it.each(["", null, undefined, "   ", "sk_vela", " sk_9router "])("resolves %j to the first active key", async (caller) => {
    expect(await resolveCliApiKey(caller)).toBe("first-active");
  });

  it("respects the caller's trimmed explicit key without a DB lookup", async () => {
    expect(await resolveCliApiKey("  explicit-key  ")).toBe("explicit-key");
    expect(getApiKeys).not.toHaveBeenCalled();
  });

  it.each(["", "sk_vela", "sk_9router"])("does not write a placeholder when there are no keys (%j)", async (caller) => {
    getApiKeys.mockResolvedValueOnce([]);
    expect(await resolveCliApiKey(caller)).toBe("");
  });

  it("does not write an inactive key or a placeholder if DB lookup fails", async () => {
    getApiKeys.mockResolvedValueOnce([{ key: "inactive", isActive: false }]);
    expect(await resolveCliApiKey("")).toBe("");
    getApiKeys.mockRejectedValueOnce(new Error("unavailable"));
    expect(await resolveCliApiKey("sk_vela")).toBe("");
  });
});
