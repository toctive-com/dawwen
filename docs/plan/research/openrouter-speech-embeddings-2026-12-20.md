# OpenRouter speech and embedding models, privacy and spending limits (2026-12-20)

Result of T0.9-90 and the documented half of T0.8-90. It settles every row of
[03-ai §1.8](../03-ai.md#18-non-chat-model-reachability-stt-tts-embeddings).

**How this was checked.** Everything here comes from public lists, OpenRouter's documentation and API description, and
the providers' own documentation, read on 2026-12-20 without an API key. **No model was called.** Nothing here says
how well a model understands Egyptian Arabic; the bake-offs T2.1-90, T3.3-90 and T3.5-90 decide that.

## 1. What changes for the plan

1. **Most dedicated providers are on OpenRouter now.** ElevenLabs Scribe v2, Deepgram Nova-3, Azure (MAI-Transcribe),
   Google Chirp 3, AssemblyAI and Cohere Transcribe all answer on one endpoint with one key. A direct adapter is needed
   only for what OpenRouter lacks: live streaming, Azure's `ar-EG` voices, Soniox, Speechmatics.
2. **`zdr: true` alone does not mean zero retention.** Every Google endpoint, OpenAI's own endpoints and a few Azure ones
   carry "Safety Retention": they may keep content to prevent abuse. Google says flagged prompts, for up to 90 days. OpenRouter lets a `zdr: true` request use such endpoints unless the account says
   **ZDR only**, and a self-serve account starts with them allowed. D-027 asks for zero retention, so the account must be
   set to ZDR only (§5).
3. **With ZDR only, no Google model is left for other people's content**, and Google was the default for voice. Strict
   alternatives exist for every kind of input (§5).
4. **The `pricing` of a speech model has no unit.** Some rows are per second, some per hour, some per token (§2). Cost
   must come from `usage.cost` in the response, never from the catalog price alone.
5. **A spent key answers 403, and may answer 402.** The code must read `error.metadata.limit_source`, not the status (§6).

## 2. Speech to text

List: `GET /api/v1/audio/transcriptions/models` (37 models; parameters per provider, no prices). Prices:
`GET /api/v1/models?output_modalities=transcription`. Call: `POST /api/v1/audio/transcriptions`, JSON with base64 audio or
OpenAI-style multipart. The provider has 60 seconds to answer. An unsupported `diarize`, `keyterms` or `verbose_json` is a 400.

"Strict ZDR" means at least one endpoint in `GET /api/v1/endpoints/zdr` with `safety_retention: false`.

| Model | Arabic (provider's documentation) | Word times | Speakers | Key terms | Price, USD per hour | Strict ZDR |
|---|---|---|---|---|---|---|
| `elevenlabs/scribe-v2` | `ar`; ElevenLabs rates it 10–20 % word errors | yes | yes | yes | 0.22 | yes |
| `deepgram/nova-3` | `ar-EG` by name | not listed | yes | yes | 0.258 | yes |
| `microsoft/mai-transcribe-2.5` | Arabic, no dialect named | yes | yes | yes | 0.10 | yes (Azure) |
| `microsoft/mai-transcribe-2` | Arabic, no dialect named | yes | yes | yes | 0.10 | yes (Azure) |
| `microsoft/azure-llm-speech` | `ar-EG` by name | yes | yes | yes | 0.36 | no |
| `cohere/transcribe-2` | Arabic; 20 % word errors on an open Arabic benchmark | yes | no | no | 0.09 | yes |
| `cohere/transcribe-2-nano` | Arabic; 22.3 % on the same benchmark | yes | no | no | 0.03 | yes |
| `google/chirp-3` | `ar-EG` by name (regions `eu`, `us`) | not listed | not listed | not listed | 0.96 | **no** (Safety Retention) |
| `assemblyai/universal-3-6-pro` | Arabic is in AssemblyAI's list; per model not checked | yes | no | yes | 0.30 | yes |
| `openai/whisper-large-v3` | not checked | yes | no | no | 0.027 | yes (DeepInfra, Together, Groq) |
| `openai/whisper-1` | not checked | yes | no | yes | 0.36 | no |
| `openai/gpt-4o-transcribe` | not checked | no | no | yes | per token | no |

- Prices are converted. The catalog gives `0.0000611` (a second) for Scribe and `0.1` (an hour) for MAI-Transcribe in the
  same field. The units are read from the providers' own prices and the size of the number; OpenRouter does not state them.
- `openai/gpt-4o-transcribe-diarize` is **not** on OpenRouter: dropped as a candidate.
- The other 25 models were not assessed. Worth a look in the bake-off: `mistralai/voxtral-small-transcribe-3-0` (strict ZDR,
  key terms, word times) and `google/gemini-3.5-transcribe` (not in the ZDR list).
- The percentages come from the vendors, use different tests and cannot be compared with each other.

## 3. Text to speech

List: `GET /api/v1/audio/speech/models` (51 models with voices, formats and streaming). Call: `POST /api/v1/audio/speech`.

| Model | Arabic (provider's documentation) | Formats | SSE | Price | Strict ZDR |
|---|---|---|---|---|---|
| `google/gemini-3.8-flash-lite-tts` | Egyptian Arabic by name in Google's speech guide | pcm, wav | yes | $0.50 in, $6 out per 1M tokens | **no** (Safety Retention) |
| `google/gemini-3.8-flash-tts` | as above | pcm, wav | yes | $0.50 in, $9 out per 1M tokens | **no** (Safety Retention) |
| `elevenlabs/eleven-v4` | `ar` | mp3, pcm | yes | $80 per 1M characters | yes |
| `elevenlabs/eleven-v4-turbo` | `ar` | mp3, pcm | yes | $40 per 1M characters | yes |
| `elevenlabs/eleven-v3` | `ar` | mp3, pcm | yes | $80 per 1M characters | yes |
| `elevenlabs/eleven-flash-v2.5` | Arabic as spoken in Saudi Arabia and the UAE | mp3, pcm | yes | $40 per 1M characters | yes |
| `microsoft/mai-voice-2.1` | **none** of its 97 voices is Arabic: dropped | mp3, pcm | no | $22 per 1M characters | yes |
| `fish-audio/s1` | not found: verify before use | mp3, pcm | no | $15 per 1M characters | no |
| `openai/gpt-audio-mini` (chat) | not checked | chat audio | yes | see the chat snapshot | no |

- At the planned 282k characters a month (§8.5 of 03-ai) ElevenLabs costs about $11 (v4 Turbo) to $23 (v4), above the
  $4.65 line. T3.3-90 has to weigh that.
- Azure's own service has two or more Egyptian voices (`ar-EG-SalmaNeural`, `ar-EG-ShakirNeural`,
  `ar-EG-Hoda:DragonLatestNeural`). They are not on OpenRouter, so they need the direct adapter.

## 4. Embeddings

List: `GET /api/v1/embeddings/models` (43 models). Call: `POST /api/v1/embeddings`. The API description has a `dimensions`
field, so 1536 can be asked for. Whether each provider behind OpenRouter obeys it needs one call with a key (T3.5-90).

| Model | Sizes | 1536 | Arabic | Price per 1M tokens | Strict ZDR |
|---|---|---|---|---|---|
| `openai/text-embedding-3-small` | 1536, can be shortened | **native** | not checked | $0.02 | yes (Azure) |
| `openai/text-embedding-3-large` | 3072, can be shortened | by shortening | not checked | $0.13 | yes (Azure) |
| `google/gemini-embedding-2` | 768, 1536 and 3072 recommended | by shortening | not checked | $0.20 | **no** (Safety Retention) |
| `cohere/embed-5-fast` | 256 to 2048, default 2048 | by setting | yes | $0.08 | yes |
| `cohere/embed-5-pro` | 256 to 2048, default 2048 | by setting | yes | $0.12 | yes |

`google/gemini-embedding-2-preview` has a released successor without `-preview`: use that. The column can stay
`halfvec(1536)`. Send `dimensions: 1536` always, and reject a vector of any other length.

## 5. Privacy per provider

| Route | Trains on the data | Keeps the data | Allowed for other people's content (D-027) |
|---|---|---|---|
| OpenRouter endpoint with `safety_retention: false` in the ZDR list | no | no | **yes** |
| OpenRouter endpoint with `safety_retention: true` | no | may keep any request, flagged or not, only to prevent abuse | no |
| OpenRouter endpoint not in the ZDR list | excluded by `data_collection: "deny"` | may | no |
| ElevenLabs, direct | not checked | yes by default; zero retention only on Enterprise | no. Through OpenRouter: yes |
| Deepgram, direct | yes, unless `mip_opt_out=true` | with the opt-out, only while processing | only with the opt-out. Through OpenRouter: yes |
| Azure Speech, direct, real-time and fast transcription | not stated on the page read | no | yes, after the training clause is confirmed (T2.1-93) |
| Azure Speech, direct, batch | not stated on the page read | the text may be stored | no |
| Soniox, direct, real-time | no | no | yes |
| Soniox, direct, async | no | up to 30 days unless deleted | no |
| Google, AssemblyAI, Cohere, OpenAI, Speechmatics, direct | not checked | not checked | no, until checked |

OpenRouter also screens every request for child abuse material, ZDR included, and may keep a flagged one for the law.
That exception applies to every route through OpenRouter.

### What to set

1. Account, *Settings → Privacy*: **ZDR only** for every group of models. It affects only requests that ask for ZDR; the
   owner's own notes can still use Google. A guardrail can set the same per key: `allow_safety_retention_google`,
   `allow_safety_retention_openai` and `allow_safety_retention_other`, all `false`.
2. Every request with other people's content: `provider.zdr: true`.
3. The catalog sync fills `has_zdr` from `GET /api/v1/endpoints/zdr` and counts an endpoint only when
   `safety_retention` is `false`.

One way back to Google exists: an own Google Cloud contract with zero retention, used through an own key that is declared as
ZDR in OpenRouter.

### Strict routes for the default chains

| Input | Models in the chains with a strict route | Models without one |
|---|---|---|
| Voice | none of the current defaults; **candidates:** `elevenlabs/scribe-v2`, `deepgram/nova-3`, `microsoft/mai-transcribe-2.5`, and `xiaomi/mimo-v2.6-flash` | every Gemini, `qwen/qwen3.8-omni-flash`, `openai/gpt-audio-mini` |
| Text and images | `anthropic/claude-haiku-5.5`, `anthropic/claude-sonnet-5.5`, `openai/gpt-6-luna` and `openai/gpt-6.1-terra` (Azure), `deepseek/deepseek-v4.1-flash`, `mistralai/mistral-5-flash`, `mistralai/mistral-large-4-0` | every Gemini, `openai/gpt-6.3-astra`, `qwen/qwen3.8-flash`, `qwen/qwen4-max` |

Voice has three strict vendors that also separate speakers, so the rule of two vendors per task (03-ai §7.5) can be met
without a direct adapter. T3.4-90 writes the exact route per task key.

## 6. Spending limits

| Question | Answer |
|---|---|
| Can a key have a monthly limit? | Yes: `limit` (USD) and `limit_reset: "monthly"` on `POST /api/v1/keys` or in the dashboard |
| When does it reset? | 00:00 UTC on the first of the month |
| Can it be raised for one run (D-083)? | Yes: `PATCH /api/v1/keys/{hash}` with the new `limit`. It does not go back by itself, so the same job must restore it |
| What does that need? | A management key. It can create and change keys, so it must not sit in CI next to the evaluation key |
| How is the remainder read? | `GET /api/v1/key` with the normal key: `limit_remaining`, `budgets`, `effective_budget` |
| Can it be exceeded? | Slightly: native web search can pass it by the cost of one request's searches |

A **guardrail** can hold a budget too: `limit_usd` with `reset_interval` on `POST /api/v1/guardrails`, then
`POST /api/v1/guardrails/{id}/assignments/keys`. It enforces nothing until it is assigned. A key limit is simpler and is
enough for one key per environment; a guardrail is useful for the privacy switches above.

| Status | `error.metadata.limit_source` | Meaning | What Dawwen does |
|---|---|---|---|
| 403 | `openrouter_key_limit` | the key's own limit is spent; `resets_at` says until when | stop AI calls, no retry, tell the owner |
| 402 | `openrouter_key_limit` | the same, as the credit-limit section describes it | the same |
| 403 | `openrouter_guardrail_budget`, `openrouter_workspace_budget` | another budget is spent | the same |
| 402 | `openrouter_credits` | the balance is too low, or the request too big | no retry; alert |
| 402 | `openrouter_in_flight_budget` | too many requests at once | wait for `Retry-After`, then retry |
| 403 | none | a content filter, missing permission or a refusal | not a budget error |

OpenRouter's pages list the key limit under both codes, so the client must accept both. **Still open in T0.8-90:** make a
key with a tiny limit, spend it, and record the real answer. That needs the owner's OpenRouter account.

## 7. Values for `ai_model_catalog`

| `kind` | `path` | `dims` | Source list |
|---|---|---|---|
| `chat` | `/api/v1/chat/completions` | null | `/api/v1/models` |
| `transcription` | `/api/v1/audio/transcriptions` | null | `/api/v1/models?output_modalities=transcription`, with abilities from `/api/v1/audio/transcriptions/models` |
| `speech` | `/api/v1/audio/speech` | null | `/api/v1/models?output_modalities=speech`, with voices from `/api/v1/audio/speech/models` |
| `embedding` | `/api/v1/embeddings` | by hand, from §4: no list gives them | `/api/v1/embeddings/models` |

`dims`: `{1536}` for `text-embedding-3-small` as used here, `{1536,3072}` for `text-embedding-3-large`, `{768,1536,3072}` for
`gemini-embedding-2`, `{256,512,768,1024,1536,2048}` for both `embed-5` models.

## 8. Sources

- OpenRouter: [speech to text](https://openrouter.ai/docs/guides/overview/multimodal/stt),
  [text to speech](https://openrouter.ai/docs/guides/overview/multimodal/tts),
  [zero data retention](https://openrouter.ai/docs/guides/features/zdr),
  [guardrails](https://openrouter.ai/docs/guides/features/guardrails),
  [limits](https://openrouter.ai/docs/api/reference/limits),
  [errors](https://openrouter.ai/docs/api/reference/errors-and-debugging),
  [API description](https://openrouter.ai/openapi.json)
- ElevenLabs: [models](https://elevenlabs.io/docs/overview/models),
  [speech to text](https://elevenlabs.io/docs/overview/capabilities/speech-to-text),
  [zero retention](https://elevenlabs.io/docs/eleven-api/resources/zero-retention-mode)
- Deepgram: [languages](https://developers.deepgram.com/docs/models-languages-overview),
  [model improvement programme](https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program)
- Microsoft: [MAI-Transcribe](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/mai-transcribe),
  [voices by language](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support),
  [speech data and privacy](https://learn.microsoft.com/en-us/azure/ai-foundry/responsible-ai/speech-service/speech-to-text/data-privacy-security)
- Google: [speech languages](https://docs.cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages),
  [Gemini speech](https://ai.google.dev/gemini-api/docs/speech-generation),
  [Gemini embeddings](https://ai.google.dev/gemini-api/docs/embeddings)
- Cohere: [Transcribe](https://docs.cohere.com/docs/transcribe), [Embed](https://docs.cohere.com/docs/cohere-embed);
  OpenAI: [embeddings](https://developers.openai.com/api/docs/guides/embeddings);
  AssemblyAI: [languages](https://www.assemblyai.com/docs/pre-recorded-audio/supported-languages);
  Soniox: [security and privacy](https://soniox.com/docs/security-and-privacy)
