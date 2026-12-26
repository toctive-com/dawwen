# OpenRouter checks with a key (2026-12-25)

Result of the checks that needed real calls: T0.9-93, T2.1-91, T2.1-92, T2.3-90, T3.4-90 and the live half of T0.8-90.
The documented half of these is in [openrouter-speech-embeddings-2026-12-20.md](openrouter-speech-embeddings-2026-12-20.md).

**How this was checked.** About 420 calls on 2026-12-25 with the owner's key, from scripts that are not kept in the
repo. They cost **$0.80** in all (`usage.cost` summed and the key's own counter), under the $2 the owner allowed. The test
audio is a 39.5 s Egyptian-Arabic dialogue of two synthetic voices (Gemini TTS, a man and a woman, six turns), cut and
looped with ffmpeg. Nothing here says how well a model understands real Egyptian speech: the bake-offs decide that
(T2.1-90). The machine-readable route per task is [zdr-routes-2026-12-25.json](zdr-routes-2026-12-25.json).

## 1. What changes for the plan

1. **A request takes at most 3 models**, not 4. The client now splits a longer chain into requests of 3 and walks on
   itself (`MAX_MODELS_PER_REQUEST`, this PR). Before this fix a chain of 4 models with the same settings got a 400.
2. **A model that must reason answers 400 to `reasoning: {enabled: false}`.** The client already sends the lowest level
   to such models (03-ai §1.5). `mistralai/mistral-large-4-0` also fails with reasoning off although the list says it
   can stop: treat it as one that must reason (`high`, its only level).
3. **Cost must come from `usage.cost`.** Providers of the same model charge different prices (Gemini 3.8 Flash was
   served at $0.75 per 1M input, the list says $0.825). Reasoning tokens are billed at the output price.
4. **OpenAI answers a `date-time` with an offset** (`+03:00`), which plain `z.iso.datetime()` rejects. `strictSchema`
   now refuses that zod type and asks for `z.iso.datetime({ offset: true })` (this PR).
5. **Anthropic caching works as planned**: a 1-hour `ttl` passes through and costs 2× input, reads cost 0.1×, and the
   rolling breakpoint on the last message reads all of the previous step. **Gemini caching is unreliable** (§4).
6. **Gemini counts audio at 25 tokens a second** (Hydrogen 30), not the 32 that 03-ai §8.5 assumes. Every audio model
   takes wav, mp3, flac, ogg, opus, webm, m4a and aac, and 20 minutes of WAV (51.2 MB as base64) in one request.
7. **`zdr: true` alone is served by Safety Retention endpoints** for every Gemini model and for OpenAI models on
   OpenAI. The account must be set to **ZDR only** (owner step, §8). With that set, every task that carries other
   people's content has a route through at least two vendors, except `tts.speak` (one vendor, T3.3-90 decides).
8. **Anthropic models cannot be forced to call a tool**: `tool_choice` `required` or a named function finds no endpoint
   (404). `auto` works. The client sends no `tool_choice` today; it must not start to for Anthropic models.

## 2. The fallback array (T0.9-93)

| `models` entries | Answer |
|---|---|
| 2 or 3 | 200, served by the first |
| 4 to 12 | 400 `'models' array must have 3 items or fewer.` |
| an id that does not exist | 400 `… is not a valid model ID`, no fallback |

## 3. Reasoning (T0.9-93)

One small arithmetic question per model and level, answer limit 4,000 tokens, `data_collection: deny`.

| Model | Off | Lowest level | `medium` | Notes |
|---|---|---|---|---|
| `google/gemini-3.8-flash` | 400 (must reason) | `low`: 172 reasoning tokens | 243 | |
| `google/gemini-3.5-flash-lite` | 400 (must reason) | `minimal`: 0 | 217 | |
| `google/gemini-3.1-flash-lite` | 0 | `minimal`: 0 | 332 | `effort: none` also 0 |
| `google/gemini-4-hydrogen` | 400 (must reason) | `low`: 214 | 227 | |
| `anthropic/claude-haiku-5.5` | 0 | `low`: 63 | 69 | `effort: none` also 0 |
| `anthropic/claude-sonnet-5.5` | 400 (must reason) | `low`: 0 | 0 | thinks in the answer text instead |
| `openai/gpt-6-luna` | 0 | `low`: 37 | 43 | |
| `openai/gpt-6.1-terra` | 0 | `low`: 17 | 31 | |
| `openai/gpt-6.2-sol` | 400 (must reason) | `low`: 0 | 14 | |
| `mistralai/mistral-5-flash` | 400 (must reason) | `low`: 48 | 51 | |
| `mistralai/mistral-large-4-0` | 400 "Provider returned error" | `high`: 142 | 113 | the list says it can stop; it cannot |
| `deepseek/deepseek-v4.1-flash` | 0 | `low`: 61 | 61 | |
| `qwen/qwen3.8-flash`, `qwen/qwen3.8-omni-flash` | 0 | `low`: 130 | 102 to 130 | |
| `xiaomi/mimo-v2.6-flash` | 0 | `low`: 65 | 88 | |

- Off is sent by the client as `effort: none` where the model allows it; that gave 0 reasoning tokens everywhere it was
  tried, except on Mistral Large.
- **Billing:** for every model `usage.cost` equals (prompt + completion tokens) × the endpoint price, with reasoning
  tokens inside the completion tokens. There is no separate reasoning price in use.
- The levels are obeyed loosely: `low` and `medium` differ little on a short question. Their real cost per task is
  measured by T2.3-92 and T2.3-97.

## 4. Prompt caching (T0.9-93)

Prefixes of about 4,000 to 15,000 tokens, sent again unchanged.

| Model | How | First call | Next call | How long it lasts |
|---|---|---|---|---|
| `anthropic/claude-haiku-5.5`, `claude-sonnet-5.5` | `cache_control: {type: "ephemeral"}` | writes at 1.25× input | reads at 0.1× | about 5 min: a miss after 7 min with no read between, and after 13 min in another run; read every few minutes it lasts (each read renews it) |
| same | `cache_control: {type: "ephemeral", ttl: "1h"}` | writes at **2×** input (`input_cache_write_1h` in the list) | reads at 0.1× | read after 7 and after 20 min with no read between |
| same, rolling breakpoint | breakpoints on the system prefix and on the last user message | writes 15,012 tokens | step 2 reads all 15,012 and writes 12 | — |
| `openai/gpt-6.1-terra`, `gpt-6-luna` | automatic, no field | **writes at 1.25× input** (`cache_write_tokens` is set) | reads at 0.05× (95 % off) | read after 7 and after 20 min with no read between |
| `google/gemini-3.8-flash`, `gemini-3.1-flash-lite` | implicit, no field | no cache, also when repeated at once | — | — |
| same | `cache_control` on the prefix | writes **and** reads in the same call: the first call already costs about a sixth of an uncached one; storage is the `input_cache_write` price | reads at 0.1× | unreliable: with one read per cache, a hit after 1 and 3 min, a miss after 2 and 5 min; read every few minutes, a miss after 4, 7 and 12 min; `ttl: "1h"` changes nothing |
| same | minimum size | below about 4,100 tokens nothing is cached (4,080 no, 4,121 yes) | — | — |
| `google/gemini-4-hydrogen` | implicit | no cache at first; from about 7 min on, 7,455 of 9,512 tokens read | — | — |
| same | `cache_control` | not cached at 4,482 tokens | — | — |

So for 03-ai §8.5 lever 4: explicit Gemini caching pays on the first call when the prefix is over about 4,100 tokens,
but no call can count on a hit later. Keep pipeline calls costed uncached, as §8.5 already does.

## 5. Strict structured output (T2.3-90)

An answer schema close to `extract.items` (nested objects, a list of objects, enums, `nullable()`, formats `date-time`,
`date`, `email`, `uuid`, a pattern, limits turned into words, a discriminated union, 7 fields with more than one type),
made by `strictSchema` and sent with `response_format: json_schema, strict: true` and `require_parameters: true`.

| Model | Accepted | Answer valid under zod |
|---|---|---|
| `openai/gpt-6.1-terra`, `openai/gpt-6-luna` (OpenAI and Azure) | yes | no: `due` came as `2026-12-30T23:59:59+03:00` |
| `deepseek/deepseek-v4.1-flash` | yes | no, the same once; yes another time |
| `anthropic/claude-haiku-5.5`, `claude-sonnet-5.5` | yes | yes |
| `google/gemini-3.8-flash`, `gemini-3.1-flash-lite` | yes | yes |
| `mistralai/mistral-5-flash` | yes | yes |

What the converter removes or refuses, sent raw to see whether each rule is needed:

| Construct | OpenAI | Anthropic | Gemini | Rule in `strictSchema` |
|---|---|---|---|---|
| 17 fields with more than one type | 200 | **400** (limit 16) | 200 | kept (`MAX_UNIONS`) |
| `oneOf` | **400** | **400** | 200 | kept (made `anyOf`) |
| an optional field (not in `required`) | **400** | 200 | 200 | kept (use `nullable()`) |
| `minLength`, `maximum` | 200 | 200 | 200 | kept, as words: stricter than needed, harmless |
| `$ref` / `$defs` | 200 | 200 | 200 | kept: stricter than needed |
| `date-time` without an offset | answers with one | — | — | **new**: refuse plain `z.iso.datetime()` |

## 6. Audio into chat models (T2.1-91)

The 39.5 s dialogue in every format, asked for a verbatim transcript.

| Model | Formats accepted | `audio_tokens` | Tokens a second | Cost for 39.5 s | 20 min WAV (51.2 MB base64) |
|---|---|---|---|---|---|
| `google/gemini-3.8-flash` | all 8 | 989 | 25 | $0.0014 | — |
| `google/gemini-3.5-flash-lite` | all 8 | 989 | 25 | $0.0007 | — |
| `google/gemini-3.1-flash-lite` | all 8 | 989 | 25 | $0.00075 | 200, 30,001 audio tokens, $0.015, 53 s |
| `google/gemini-4-hydrogen` | all 8 | 1,190 | 30 | $0.003 to $0.008 | — |
| `qwen/qwen3.8-omni-flash` | all 8 | **0** (prompt 302) | about 7 as prompt tokens | $0.00013 | 200, $0.0013, 55 s |
| `xiaomi/mimo-v2.6-flash` | all 8 | **0** (prompt 274) | about 6 as prompt tokens | $0.00006 to $0.00024 | 200, $0.0011, 64 s |

All 8 = wav, mp3, flac, ogg, opus, webm, m4a, aac. Facts for 03-ai §3.2 and §3.3:

- **Opus is accepted everywhere**, so the server can send Opus at about 24 kbit/s instead of WAV; no request came near a
  size limit. A 5-min chunk is 12.8 MB as base64 WAV and about 1.2 MB as Opus.
- Gemini's rate is **25 tokens/s** (Hydrogen 30). 03-ai §8.5 assumes 32, so its STT lines are about 20 % high.
- Qwen and MiMo put audio into `prompt_tokens` and leave `audio_tokens` at 0: the cost cannot be split by kind for them.
- One price per provider: MiMo was served by four providers at four prices for the same input.

## 7. The transcription endpoint (T2.1-92)

`POST /api/v1/audio/transcriptions`, JSON with `input_audio` (base64 mp3). 5-min runs use the looped dialogue.

| Model | `ar` | `ar-EG` | Word times | Speakers | Key terms | 5 min: seconds (real-time factor) | Cost per hour (from `usage.cost`) | `zdr: true` |
|---|---|---|---|---|---|---|---|---|
| `elevenlabs/scribe-v2` | yes | **400** | yes | yes, `speaker_0`… | yes (+$0.05/h) | 17.1 (0.057) | $0.22 | served |
| `deepgram/nova-3` | yes | yes | yes | yes, `0`… | yes | 12.8 (0.043) | $0.26 | served |
| `microsoft/mai-transcribe-2.5` | yes | yes | yes | yes, `0`… | yes | 12.8 (0.043) | $0.10 | served |
| `microsoft/mai-transcribe-2` | yes | yes | yes | yes, `0`… | yes | 10.5 (0.035) | $0.10 | served |
| `microsoft/azure-llm-speech` | yes | yes | yes | yes, `1`… | yes | 9.6 (0.032) | $0.36 | **404**, no ZDR endpoint |
| `cohere/transcribe-2` | yes | **400** | yes | **400** | **400** | 12.7 (0.042) | $0.09 | served |
| `mistralai/voxtral-small-transcribe-3-1` | yes | **400** | **400** (segments only) | **400** | yes | 20.5 (0.068) | $0.24 | served |
| `google/chirp-3` | yes | yes | **400** (`json` only) | **400** | **400** | **400: at most 60 s of audio** | $0.96 | served (Safety Retention) |

- Every model that separates speakers found both voices and the six turns; Nova put one word of a turn on the wrong
  side once. The label differs per provider (`speaker_0`, `0`, `1`), so the adapter must map labels to `S1…Sn`.
- **Real-time factor 0.03 to 0.07**: a 5-min chunk comes back in 10 to 21 s, far inside the 60 s timeout. 03-ai §3.3
  can keep chunks of up to 300 s on `openrouter-stt`, except `chirp-3`, which takes 60 s at most.
- Send `language: "ar"`: `ar-EG` is refused by three of the eight.
- Key terms changed spelling: with `شركة النور` given, Nova wrote `شركة` instead of `شركه`.
- An unsupported field is a 400 with a clear message, as the documentation said.

## 8. Zero-retention routes (T3.4-90)

**Rule:** a model has a route when `GET /api/v1/endpoints/zdr` lists an endpoint for it with `safety_retention: false`
**and** a call with `provider.zdr: true` was served (audio and images sent where the task needs them). Calls with
`zdr: true` on this account were also served by Safety Retention endpoints (every Gemini, OpenAI's own endpoints),
because the account is not set to ZDR only. Calls pinned to Azure (`provider.only: ["azure"]`) showed that
`gpt-6.1-terra` and `gpt-6-luna` work there with images, tools and a strict schema.

**Owner step:** OpenRouter → Settings → Privacy → **ZDR only** for every group of models. Without it D-027 does not hold.

| Model | Strict endpoints | Input price per 1M | Cache read per 1M |
|---|---|---|---|
| `anthropic/claude-haiku-5.5` | Google Vertex, Amazon Bedrock | $0.10 | $0.01 |
| `anthropic/claude-sonnet-5.5` | Google Vertex, Amazon Bedrock | $2.00 | $0.10 |
| `openai/gpt-6-luna` | Azure | $0.10 | $0.01 |
| `openai/gpt-6.1-terra` | Azure | $1.00 | $0.05 |
| `mistralai/mistral-5-flash` | Mistral (`mistral/zdr`) | $0.105 | $0.0125 |
| `mistralai/mistral-large-4-0` | Mistral (`mistral/zdr`) | $0.70 | $0.07 |
| `deepseek/deepseek-v4.1-flash` | 26 providers | $0.05 to $0.58 | yes |
| `xiaomi/mimo-v2.6-flash` (audio and images too) | Inworld, Venice, DeepInfra, Featherless | $0.126 to $0.25 | yes |
| `elevenlabs/scribe-v2`, `deepgram/nova-3`, `microsoft/mai-transcribe-2.5` | their own | §7 | — |
| none: every Gemini, `openai/gpt-6.2-sol`, both Qwen, `microsoft/azure-llm-speech`, `google/chirp-3`, `google/gemini-3.8-flash-lite-tts` | | | |

Every strict chat endpoint lists a cache-read price, so the ZDR routes cache like the defaults.

**Route per task** (`third_party = true`; vendor = slug prefix; candidates from 03-ai §7.5). The JSON file has the same
data, with the default models that lack a route and the providers of each model.

| Task | Route, in order | Vendors |
|---|---|---|
| `stt.transcribe` | scribe-v2, nova-3, mai-transcribe-2.5 (all `openrouter-stt`), mimo-v2.6-flash | 4 |
| `stt.diarize` | scribe-v2, nova-3, mai-transcribe-2.5 | 3 |
| `extract.items` | gpt-6.1-terra, claude-haiku-5.5, gpt-6-luna, mistral-5-flash | 3 |
| `extract.image` | gpt-6.1-terra, claude-haiku-5.5, mistral-5-flash | 3 |
| `intent.whatsapp` | claude-haiku-5.5, gpt-6-luna, deepseek-v4.1-flash (the default chain as it is) | 3 |
| `parse.email` | claude-haiku-5.5, gpt-6-luna, deepseek-v4.1-flash | 3 |
| `agent.chat`, `agent.tool_use` | claude-haiku-5.5, gpt-6-luna, mistral-5-flash | 3 |
| `agent.chat.deep` | gpt-6.1-terra, claude-sonnet-5.5, claude-haiku-5.5, mistral-large-4-0 | 3 |
| `summarize.meeting` | claude-sonnet-5.5, gpt-6.1-terra | 2 |
| `text.cleanup` | mistral-5-flash, claude-haiku-5.5, gpt-6-luna | 3 |
| `route.workspace`, `nudge.compose`, `search.rewrite` | claude-haiku-5.5, gpt-6-luna, mistral-5-flash | 3 |
| `brief.morning.script`, `plan.daily` | gpt-6.1-terra, claude-sonnet-5.5, mistral-large-4-0 | 3 |
| `close.day` | claude-sonnet-5.5, claude-haiku-5.5, gpt-6.1-terra, mistral-large-4-0 | 3 |
| `tts.speak` | eleven-v4-turbo only (T3.3-90 decides) | 1 |
| `embed.text` | decided by T3.5-90 (`text-embedding-3-small` has a strict Azure endpoint) | — |

- **Every task with third-party use has at least two vendors** (`tts.speak` aside, which T3.3-90 settles), so the Azure `ar-EG` / ElevenLabs-tier adapter of 03-ai
  §7.5 rule 2 is **not** a tracked requirement: `stt.transcribe` and `stt.diarize` have three strict speech vendors on
  OpenRouter.
- Defaults that have no route (a candidate takes their place for third-party calls once it passes the exact-floor cases
  of §7.5): every Gemini default, `gpt-6.2-sol` in `plan.daily`, both Qwen models.
- **What the routes cost (estimate for 03-ai §8.5, not yet applied to its table):** external captures move from Gemini to
  Scribe ($0.22/h, +$0.0004 per 45 s note) and from Gemini 3.8 Flash to terra for `extract.items` (about +$0.004 per
  capture); intents and tainted agent turns already run on Haiku, which has a route, so they cost nothing extra. At the
  §8.5 volumes (4 external captures a day) the third-party line is about **$0.52 a month instead of $1.10**. Meetings,
  always ZDR: Scribe at $0.22/h is about $1.73 a month for STT instead of $2.37, and Sonnet instead of Hydrogen for the
  summary adds about $0.20. §8.5 is re-priced in the PR that adds the candidates to the chains (T0.8-93), together with
  the audio rate of §6.

## 9. Spending limits (T0.8-90)

| What was tried | Answer |
|---|---|
| `GET /api/v1/key` | `limit`, `limit_remaining`, `budgets[]`, `effective_budget`, `data_policy` (incl. `zdr_required` per vendor group and `paid_model_training_disabled: true`), as documented |
| A request whose `max_tokens` the balance could not cover (`gpt-5.5-pro`, 128,000) | **402** before any cost: `{"code":402,"message":"This request requires more credits, or fewer max_tokens…","metadata":{"limit_source":"openrouter_credits","remedy_hint":"…","provider_name":null}}` |
| A key whose own limit is spent | **not tried**: it needs a second key with a tiny limit, which the owner did not create |

The client maps every answer with a `limit_source` other than `openrouter_in_flight_budget` to `E_AI_NO_CREDIT`, and
the real 402 is now a test case. The spent-key answer (403 or 402 with `openrouter_key_limit`) stays open until a key
with a $0.01 limit is spent once.

## 10. Still open

- T0.8-90: the answer of a key whose own limit is spent (§9).
- Account → Privacy → ZDR only (owner, §8).
- T0.8-93: put the routes of §8 into the chains and `resolveTask`, add the two-vendor test, and re-price 03-ai §8.5.
