import { it, expect } from "vitest";
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS } from "open-sse/handlers/codexSttAudio.js";
import { getModelsByProviderId } from "@/shared/constants/models.js";
import { MEDIA_PROVIDER_KINDS, OAUTH_PROVIDERS } from "@/shared/constants/providers.js";
import { buildModelGroups } from "@/shared/utils/selectableModels.js";

it("documents Codex OAuth reuse and ffmpeg limits and lists only supported transcription formats", () => {
  const provider = OAUTH_PROVIDERS.codex;
  expect(provider.serviceKinds).toContain("stt");
  expect(provider.sttConfig).toMatchObject({ authType: "oauth", format: "codex-transcribe" });
  expect(provider.kindNotice.stt).toContain("same Codex OAuth connection as chat");
  expect(provider.kindNotice.stt).toContain("ffmpeg");
  expect(provider.kindNotice.stt).toContain(`${MAX_AUDIO_BYTES / 1024 ** 2} MiB and ${MAX_AUDIO_SECONDS} seconds`);
  expect(provider.kindNotice.stt).toContain("json or text only");
  expect(MEDIA_PROVIDER_KINDS.find(({ id }) => id === "stt").endpoint).toEqual({
    method: "POST", path: "/v1/audio/transcriptions",
  });
  expect(getModelsByProviderId("codex").filter(({ kind }) => kind === "stt")).toMatchObject([
    { id: "transcribe", params: ["response_format"], responseFormats: ["json", "text"] },
  ]);
});

it("offers eligible transcription models without advertising Codex in Vela's free catalog", () => {
  const groups = buildModelGroups({
    kindFilter: "stt",
    connections: [{ provider: "codex" }, { provider: "groq" }],
  });
  expect(groups.codex).toBeUndefined();
  expect(groups.groq.models).toContainEqual(expect.objectContaining({
    kind: "stt", value: "groq/whisper-large-v3",
  }));
});
