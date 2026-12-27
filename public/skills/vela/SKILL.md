---
name: vela
description: Entry point for Vela — local AI gateway with OpenAI-compatible REST for chat, image, TTS, embeddings, web search, web fetch. Use when the user mentions Vela, VELA_URL, or wants AI without writing provider boilerplate. This skill covers setup + indexes capability skills; open the relevant local SKILL.md below when needed.
---

# Vela

Local AI gateway exposing OpenAI-compatible REST. One key, many providers, auto-fallback.

## Setup

Use the URL of the running Vela dashboard, without `/dashboard` or `/v1`.
The source checkout defaults to port 20127; the CLI defaults to 20128. Confirm
the port belongs to Vela before sending credentials or requests.

```bash
export VELA_URL="http://127.0.0.1:20127"
```

Configure `VELA_API_KEY` with a Vela key in the caller's
secret store. Use `Authorization: Bearer ${VELA_API_KEY}` on requests, including
model discovery. If authentication is off, omit the header. Never paste keys in chat or save them in this file.

## Discover models

```bash
curl -H "Authorization: Bearer $VELA_API_KEY" "$VELA_URL/v1/models"                  # chat/LLM (default)
curl -H "Authorization: Bearer $VELA_API_KEY" "$VELA_URL/v1/models/image"            # image-gen
curl -H "Authorization: Bearer $VELA_API_KEY" "$VELA_URL/v1/models/tts"              # text-to-speech
curl -H "Authorization: Bearer $VELA_API_KEY" "$VELA_URL/v1/models/embedding"        # embeddings
curl -H "Authorization: Bearer $VELA_API_KEY" "$VELA_URL/v1/models/web"              # web search + fetch (entries have `kind` field)
curl -H "Authorization: Bearer $VELA_API_KEY" "$VELA_URL/v1/models/stt"              # speech-to-text
curl -H "Authorization: Bearer $VELA_API_KEY" "$VELA_URL/v1/models/image-to-text"    # vision
```

Use `data[].id` as `model` field in requests. Combos appear with `owned_by:"combo"`.

Response shape:
```json
{ "object": "list", "data": [
  { "id": "openai/gpt-5", "object": "model", "owned_by": "openai", "created": 1735000000 },
  { "id": "tavily/search", "object": "model", "kind": "webSearch", "owned_by": "tavily", "created": 1735000000 }
]}
```

## Capability skills

Open the relevant local guide:

| Capability | Guide |
|---|---|
| Chat / code-gen | [vela-chat](../vela-chat/SKILL.md) |
| Image generation | [vela-image](../vela-image/SKILL.md) |
| Video generation | [vela-video](../vela-video/SKILL.md) |
| Text-to-speech | [vela-tts](../vela-tts/SKILL.md) |
| Speech-to-text | [vela-stt](../vela-stt/SKILL.md) |
| Embeddings | [vela-embeddings](../vela-embeddings/SKILL.md) |
| Web search | [vela-web-search](../vela-web-search/SKILL.md) |
| Web fetch (URL → markdown) | [vela-web-fetch](../vela-web-fetch/SKILL.md) |

## Errors

- 401 → set/refresh `VELA_API_KEY` (Dashboard → Keys)
- 400 `Invalid model format` → check `model` exists in `/v1/models/<kind>`
- 503 `All accounts unavailable` → wait `retry-after` or add another provider account
