# OpenRouter ZDR routes, caching and reasoning per seed model (2026-12-23)

Documented half of T3.4-90, T0.9-93 and T2.1-91, with a short status for T0.8-90, T2.1-92 and T2.3-90. It builds on
the [2026-12-20 note](openrouter-speech-embeddings-2026-12-20.md) (T0.9-90) and the
[2026-12-23 catalog snapshot](openrouter-models-2026-12-23.md).

**How this was checked.** Public lists and OpenRouter's documentation, read on 2026-12-23 **without an API key**:
`GET /api/v1/models` (plain, `?output_modalities=all` and `=transcription`), `GET /api/v1/endpoints/zdr` (1,196
endpoints), `GET /api/v1/models/{id}/endpoints`, `GET /api/v1/audio/transcriptions/models`, `GET /api/v1/providers`,
`openapi.json`, and the guides for ZDR, provider routing, model fallbacks, prompt caching, reasoning tokens, audio input,
structured outputs, limits and errors. **No model was called and no credit was spent ($0.00).** The repository has no
OpenRouter key: the only `.env` files hold `AI_FAKE` and `DATABASE_URL`. Everything that needs a call is listed in §6.

## 1. What changes for the plan

1. **Every default task that carries third-party content has a strict ZDR route with at least two vendors**, once the
   §7.5 candidates are appended (§3). Voice has four (ElevenLabs, Deepgram, Microsoft, Xiaomi) and diarized voice three,
   so the Azure `ar-EG` / ElevenLabs adapter is **not** a tracked requirement of T2.1-93 on today's list.
2. **Anthropic's strict routes are Google Vertex and Amazon Bedrock**, not Anthropic itself (the ZDR guide: enforcing ZDR
   for the Anthropic group "removes first-party Anthropic endpoints"). Bedrock does **not** list `structured_outputs` for
   `claude-haiku-5.5` or `claude-sonnet-5.5`, so a structured third-party call must send
   `provider.require_parameters: true`; it then lands on Vertex only, one provider.
3. **OpenAI's strict routes are Azure only**, for `gpt-6-luna` and `gpt-6.1-terra`. `gpt-6.2-sol` has no strict route (its
   Azure endpoint keeps Safety Retention), so it drops out of every ZDR chain.
4. **`gpt-6.1-terra` caching costs more than §8.5 assumed:** a cache write is 1.25× input (the guide: GPT-5.6 and later pay
   it even with automatic caching) and a read is 0.05×. §8.5 assumed no write premium and 0.1× reads. Net for the deep
   agent tier: **+$0.51/month**. One-shot terra calls (`plan.daily`, `brief.morning.script`) should turn caching off
   (`prompt_cache_options.mode: "explicit"` with no breakpoint), or they pay +25 % input for nothing (§4).
5. **The ZDR premium is smaller than §8.5's $1.10 line**: Haiku is served strictly at its list price, so WhatsApp intents
   and tainted agent turns cost nothing extra. Re-priced line ≈ **$0.35/month**; meetings get cheaper on a strict STT
   model. Net of all documented-price corrections ≈ **−$0.84/month** (§5). Nothing here is measured.
6. **`gemini-3.1-flash-lite` audio input costs 0.5 per 1M, twice its text price.** The other Gemini audio prices equal
   their text prices.
7. **New strict STT candidate:** `elevenlabs/scribe-v3` (≈ $0.20/h, diarization, strict ZDR) appeared since 2026-12-20.
   Worth adding to the T2.1-90 bake-off.

## 2. Strict ZDR endpoints of every chain model and candidate

"Strict" = listed in `GET /api/v1/endpoints/zdr` with `safety_retention: false`. Prices per 1M tokens unless noted;
"same" = the endpoint price equals the list price. "Caches" = what the endpoint prices: a cache-read price means the
provider caches; the ZDR guide counts in-memory caching as not retaining, so ZDR routing may use it.

| Model | Strict providers | ZDR price vs list | Caches on the strict endpoint | Structured / tools there |
|---|---|---|---|---|
| `anthropic/claude-haiku-5.5` | Google Vertex, Amazon Bedrock | same (0.1/0.5) | `cache_control`: read 0.01, write 0.125, 1 h write 0.2 | Vertex yes/yes; **Bedrock no**/yes |
| `anthropic/claude-sonnet-5.5` | Google Vertex, Amazon Bedrock | same (2/10) | read 0.1, write 2.5, 1 h write 4 | Vertex yes/yes; **Bedrock no**/yes |
| `openai/gpt-6-luna` | Azure | same (0.1/0.5) | automatic; read 0.01, write 0.125 | yes/yes |
| `openai/gpt-6.1-terra` | Azure | same (1/5) | automatic; read 0.05, write 1.25 | yes/yes |
| `deepseek/deepseek-v4.1-flash` | 15 providers (DeepInfra, Fireworks, Together, …) | from 0.03/0.3 (Relace) to 0.58/2.4; list 0.13/0.59 | implicit, all 15 | yes/yes |
| `mistralai/mistral-5-flash` | Mistral (`mistral/zdr`) | **0.105/0.3 vs 0.084/0.24 (+25 %)** | implicit, read 0.0125 | yes/yes |
| `mistralai/mistral-large-4-0` | Mistral (`mistral/zdr`) | same (0.7/2.1) | implicit, read 0.07 | yes/yes |
| `xiaomi/mimo-v2.6-flash` | Inworld, DeepInfra, Featherless | 0.126/0.252 (Inworld) to 0.25/0.8; DeepInfra up 85 % over a day | implicit | yes/yes; audio input per endpoint not listed |
| `elevenlabs/scribe-v2` | ElevenLabs | $0.22/h | — | diarize, keyterms |
| `elevenlabs/scribe-v3` (new) | ElevenLabs | $0.20/h | — | diarize |
| `deepgram/nova-3` | Deepgram | $0.258/h | — | diarize, keyterms |
| `microsoft/mai-transcribe-2.5` | Azure | $0.10/h | — | diarize, keyterms |
| `elevenlabs/eleven-v4-turbo` (TTS) | ElevenLabs | $40 per 1M characters | — | — |

**No strict endpoint:** every Gemini model (Vertex endpoints keep Safety Retention; AI Studio is not in the list),
`qwen/qwen3.8-omni-flash` and `qwen/qwen3.8-flash` (Alibaba only), `meta/muse-ember-1.1`, `openai/gpt-6.2-sol`,
`openai/gpt-audio-mini`, `openai/gpt-audio`, `google/gemini-3.8-flash-lite-tts`.

**`provider.data_collection: "deny"`** only keeps endpoints that do not collect data (provider-selection guide). A ZDR
endpoint collects nothing, so on a `zdr: true` call it changes nothing. On owner calls it may remove endpoints whose
provider retains data; the endpoint lists do not publish each provider's policy, and `GET /api/v1/models/user` (which
applies the account's privacy settings) needs a key. Most exposed: `qwen/qwen3.8-omni-flash` and `qwen/qwen3.8-flash`,
served only by Alibaba. **Still open** (§6).

## 3. `zdr_route` per task key

The chain `resolveTask` returns with `third_party=true`: the default chain filtered to strict models, then the §7.5
candidates in their order. "ZDR budget fallback" replaces a budget fallback that has no strict route. Vendor =
OpenRouter slug prefix. These are routes, not approvals: each candidate still has to pass the exact-floor cases of its
task (§7.5, §6.4 "Third-party route rule") before it serves a third-party call.

| Task key | `zdr_route` (in order) | Vendors | Budget fallback on the ZDR route | Notes |
|---|---|---|---|---|
| `stt.transcribe` | `elevenlabs/scribe-v2`, `deepgram/nova-3`, `microsoft/mai-transcribe-2.5` (`openrouter-stt`), `xiaomi/mimo-v2.6-flash` (`openrouter-llm`) | 4 | `microsoft/mai-transcribe-2.5` | No default is strict. mimo's endpoints do not list audio input: a call must confirm it |
| `stt.diarize` | `elevenlabs/scribe-v2`, `deepgram/nova-3`, `microsoft/mai-transcribe-2.5` | 3 | `microsoft/mai-transcribe-2.5` | Always ZDR, so this is its only route (§7.5) |
| `text.cleanup` | `mistralai/mistral-5-flash`, `anthropic/claude-haiku-5.5`, `openai/gpt-6-luna` | 3 | `greedy` (code) | |
| `extract.items` | `openai/gpt-6.1-terra`, `anthropic/claude-haiku-5.5`, `openai/gpt-6-luna`, `mistralai/mistral-5-flash` | 3 | `anthropic/claude-haiku-5.5` | `require_parameters: true` (Bedrock lacks structured outputs) |
| `extract.datetime` | `anthropic/claude-haiku-5.5`, `openai/gpt-6-luna` | 2 | `greedy` | |
| `route.workspace` | `anthropic/claude-haiku-5.5`, `openai/gpt-6-luna`, `mistralai/mistral-5-flash` | 3 | `greedy` | |
| `intent.whatsapp` | `anthropic/claude-haiku-5.5`, `openai/gpt-6-luna`, `deepseek/deepseek-v4.1-flash` | 3 | `anthropic/claude-haiku-5.5` | The whole default chain is strict |
| `parse.email` | `anthropic/claude-haiku-5.5`, `openai/gpt-6-luna`, `deepseek/deepseek-v4.1-flash` | 3 | **`anthropic/claude-haiku-5.5`** | Its budget fallback is "same" = `gemini-3.1-flash-lite`, which has no strict route |
| `extract.image` | `openai/gpt-6.1-terra`, `anthropic/claude-haiku-5.5`, `mistralai/mistral-5-flash` | 3 | `pause` | Image input on each strict endpoint needs a call (T1.6-90) |
| `agent.chat` | `anthropic/claude-haiku-5.5`, `openai/gpt-6-luna`, `mistralai/mistral-5-flash` | 3 | `anthropic/claude-haiku-5.5` | |
| `agent.chat.deep` | `openai/gpt-6.1-terra`, `anthropic/claude-sonnet-5.5`, `mistralai/mistral-large-4-0` | 3 | `anthropic/claude-haiku-5.5` | |
| `agent.tool_use` | `anthropic/claude-haiku-5.5`, `openai/gpt-6-luna`, `mistralai/mistral-5-flash` | 3 | `pause` | |
| `search.rewrite` | `anthropic/claude-haiku-5.5`, `openai/gpt-6-luna`, `mistralai/mistral-5-flash` | 3 | same (`claude-haiku-5.5`) | |
| `nudge.compose` | `anthropic/claude-haiku-5.5`, `openai/gpt-6-luna`, `mistralai/mistral-5-flash` | 3 | `template` | |
| `summarize.meeting` | `anthropic/claude-sonnet-5.5`, `openai/gpt-6.1-terra` | 2 | **none strict** | Budget fallback `gemini-3.8-flash` has no strict route; at `capped` meetings wait in the queue (§7.5) unless a strict fallback (e.g. `claude-haiku-5.5`) passes the floors |
| `plan.daily` | `openai/gpt-6.1-terra`, `anthropic/claude-sonnet-5.5`, `mistralai/mistral-large-4-0` | 3 | `greedy` | `gpt-6.2-sol` drops out |
| `brief.morning.script` | `openai/gpt-6.1-terra`, `anthropic/claude-sonnet-5.5`, `mistralai/mistral-large-4-0` | 3 | `template` | |
| `close.day` | `anthropic/claude-sonnet-5.5`, `openai/gpt-6.1-terra`, `mistralai/mistral-large-4-0` | 3 | `anthropic/claude-haiku-5.5` | |
| `tts.speak` | `elevenlabs/eleven-v4-turbo` | 1 | `pause` (text shown) | The seed `gemini-3.8-flash-lite-tts` is owner-only; T3.3-90 decides |
| `embed.text` | — | — | FTS only | T3.5-90 |
| `stt.utterance`, `agent.summarize` | — | — | — | No third-party input (§1.2) |

Machine-readable form for the harness (T2.3-91) and the T0.8-93 vendor test; the provider pin applies to every
Anthropic entry on a structured call:

```json
{
  "snapshot": "2026-12-23",
  "rule": "strict ZDR = endpoints/zdr with safety_retention false",
  "request": { "provider": { "zdr": true, "data_collection": "deny", "require_parameters": true } },
  "zdr_route": {
    "stt.transcribe": ["openrouter-stt:elevenlabs/scribe-v2", "openrouter-stt:deepgram/nova-3", "openrouter-stt:microsoft/mai-transcribe-2.5", "openrouter-llm:xiaomi/mimo-v2.6-flash"],
    "stt.diarize": ["openrouter-stt:elevenlabs/scribe-v2", "openrouter-stt:deepgram/nova-3", "openrouter-stt:microsoft/mai-transcribe-2.5"],
    "text.cleanup": ["mistralai/mistral-5-flash", "anthropic/claude-haiku-5.5", "openai/gpt-6-luna"],
    "extract.items": ["openai/gpt-6.1-terra", "anthropic/claude-haiku-5.5", "openai/gpt-6-luna", "mistralai/mistral-5-flash"],
    "extract.datetime": ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna"],
    "route.workspace": ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna", "mistralai/mistral-5-flash"],
    "intent.whatsapp": ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna", "deepseek/deepseek-v4.1-flash"],
    "parse.email": ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna", "deepseek/deepseek-v4.1-flash"],
    "extract.image": ["openai/gpt-6.1-terra", "anthropic/claude-haiku-5.5", "mistralai/mistral-5-flash"],
    "agent.chat": ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna", "mistralai/mistral-5-flash"],
    "agent.chat.deep": ["openai/gpt-6.1-terra", "anthropic/claude-sonnet-5.5", "mistralai/mistral-large-4-0"],
    "agent.tool_use": ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna", "mistralai/mistral-5-flash"],
    "search.rewrite": ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna", "mistralai/mistral-5-flash"],
    "nudge.compose": ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna", "mistralai/mistral-5-flash"],
    "summarize.meeting": ["anthropic/claude-sonnet-5.5", "openai/gpt-6.1-terra"],
    "plan.daily": ["openai/gpt-6.1-terra", "anthropic/claude-sonnet-5.5", "mistralai/mistral-large-4-0"],
    "brief.morning.script": ["openai/gpt-6.1-terra", "anthropic/claude-sonnet-5.5", "mistralai/mistral-large-4-0"],
    "close.day": ["anthropic/claude-sonnet-5.5", "openai/gpt-6.1-terra", "mistralai/mistral-large-4-0"],
    "tts.speak": ["openrouter-tts:elevenlabs/eleven-v4-turbo"]
  },
  "zdr_budget_fallback": {
    "stt.transcribe": "openrouter-stt:microsoft/mai-transcribe-2.5",
    "stt.diarize": "openrouter-stt:microsoft/mai-transcribe-2.5",
    "parse.email": "anthropic/claude-haiku-5.5",
    "summarize.meeting": null
  },
  "zdr_vendor_count": {
    "stt.transcribe": 4, "stt.diarize": 3, "text.cleanup": 3, "extract.items": 3, "extract.datetime": 2,
    "route.workspace": 3, "intent.whatsapp": 3, "parse.email": 3, "extract.image": 3, "agent.chat": 3,
    "agent.chat.deep": 3, "agent.tool_use": 3, "search.rewrite": 3, "nudge.compose": 3, "summarize.meeting": 2,
    "plan.daily": 3, "brief.morning.script": 3, "close.day": 3, "tts.speak": 1
  }
}
```

`tts.speak` is the only single-vendor route. It is not a third-party task in §1.2; sections that quote external text
fall back to text only (§4.2) until T3.3-90 picks a voice.

## 4. Caching, reasoning and fallbacks (T0.9-93, from the documentation and the catalog)

| Question | Answer | Source |
|---|---|---|
| Maximum length of the `models` array | **Not documented any more** for Chat Completions: the guide lists no limit and the OpenAPI `ChatModelNames` has no `maxItems`. The Anthropic Messages endpoint's `fallbacks` takes **at most 3** entries (400 above). Still needs one call with 4–5 models | model-fallbacks guide; `openapi.json` |
| Reasoning levels per model | The catalog's `reasoning` object matches §1.5: must think at `low` = `gemini-3.8-flash`, `gemini-4-hydrogen`, `mistral-5-flash`, `claude-sonnet-5.5`, `gpt-6.2-sol`; at `minimal` = `gemini-3.5-flash-lite`, `meta/muse-ember-1.1`. `none` accepted by `gemini-3.1-flash-lite`, `claude-haiku-5.5`, `gpt-6-luna`, `gpt-6.1-terra`, `deepseek-v4.1-flash`, `mistral-large-4-0`. Qwen takes only `enabled`/`max_tokens`. Sending `none` to a `mandatory` model is rejected | catalog; reasoning guide |
| Is the level obeyed? | **Needs calls** | — |
| `reasoning_tokens` billing | Billed at the output price: `pricing.internal_reasoning` equals `completion` on every Gemini row | catalog |
| Anthropic `ttl: "1h"` | Passed through on Anthropic, Bedrock and Vertex; write 2× input (Haiku 0.2, Sonnet 4 per 1M), 5-minute write 1.25×, read 0.1×; up to 4 breakpoints; minimum 512 tokens for Haiku 5.5 and Sonnet 5.5 | caching guide; catalog `input_cache_write_1h` |
| Rolling last-message breakpoint | Supported two ways: an explicit `cache_control` on the last message, or one top-level `cache_control` that "advances" with the conversation (Anthropic, Vertex, Azure, Bedrock) | caching guide |
| OpenAI (`gpt-6.1-terra`) automatic cache | Read **0.05×** (0.05 per 1M), write **1.25×** (1.25 per 1M), minimum 1,024 tokens; caching can be turned off per request (`prompt_cache_options.mode: "explicit"`, no breakpoint); a 12-hour TTL exists (write 2.5×) | catalog; caching guide |
| Gemini implicit cache | TTL "on average 3–5 minutes"; the guide says reads cost 0.25×, but the catalog prices reads at **0.1×** (`gemini-3.8-flash` 0.0825 of 0.825). The Vertex endpoints of the 3.x flash models report `supports_implicit_caching: false` because they also price writes, so whether implicit hits happen there needs a call | caching guide; catalog; endpoints API |
| Gemini explicit cache | Via `cache_control` (only the last breakpoint counts); 5-minute TTL that does not refresh, so **no ≥ 1 h Gemini cache through OpenRouter** (§8.5 lever 4 as written is not available); write = input price + 5 minutes of storage, storage ≈ $0.50 per 1M tokens per hour for `gemini-3.8-flash`, $1 for both flash-lite models (from `input_cache_write` × 12); minimum 1,024–4,096 tokens (documented for 2.5 models only); input audio skips explicit caching | caching guide; catalog |

## 5. §8.5 at documented prices (not measured)

| Change | Δ $/month | Math |
|---|---|---|
| `agent.chat.deep` with terra's write premium and 0.05× reads | +0.51 | 30k×1.25 + (30k×0.05 + 2k×1.25) + (32k×0.05 + 2.5k) + (34k×0.05 + 2.5k) = 49.8k eff. per turn (was 45.6k) |
| `plan.daily` and `brief.morning.script` if caching stays on | +0.26 | one-shot prompts written at 1.25× and never read; **0 with caching turned off** (not counted in the net) |
| `review.weekly` | ±0 | 60k×1.25 + 7 × (60k×0.05 + 3k×1.25) = 122.3k (was 123k) |
| `extract.items` Gemini reads at 0.1× instead of 0.25× | −0.20 | 5.5k × (0.75 + 0.25×0.1) + 1.95k = 6.21k eff. (was 6.42k); if implicit caching never hits, +1.02 instead |
| `stt.utterance` audio at 0.5 | +0.04 | 5.1k audio tokens × 0.25/1M × 30 |
| Third-party line re-priced on the strict routes | −0.75 | intents and tainted turns on Haiku (Vertex) at list price: +0; 4 external captures on `gpt-6.1-terra` uncached (7.45k in, 1.2k out, `none`) = $0.01345 vs $0.01066 default: +$0.0112/day; 4 external voice notes on `scribe-v2` ($0.22/h vs ≈ $0.21/h): +$0.0005/day → **≈ $0.35** (was $1.10) |
| Meetings on the strict route | −0.44 | `stt.diarize` on `scribe-v2`: 7.5 h × $0.22 × 1.05 = $1.73 (was $2.37); `summarize.meeting` on `claude-sonnet-5.5` (25k/3k): $0.08 vs $0.06 per meeting, +$0.20 |
| **Net** | **≈ −0.84** | subtotal ≈ $40.28, ≈ $48.34 with 20 % contingency |

External images (`extract.image`) are not in the third-party line yet; at 3 images a day on the strict route
(terra, 3.5k/600) they would cost about the same as on the default.

## 6. Still open (needs the key)

| Task | What is left | Calls and estimate |
|---|---|---|
| T0.8-90 | Spend a key with a tiny limit and record the real status code and `error.metadata` (the docs now say 403 with `openrouter_key_limit`; the credit-limit section still lists 402) | 1 management-key action + 2 calls, < $0.01 |
| T0.9-93 | `models` array limit (send 4 and 5 models); reasoning `none`/lowest level obeyed on each seed (check `reasoning_tokens`); Gemini implicit hits on Vertex; Haiku 1 h write and terra write/read seen in `usage` | ≈ 25 short calls, < $0.10 |
| T2.1-91 | `usage.audio_tokens` per second and `usage.cost` per audio model on a 5 s synthetic clip; which `input_audio` formats each seed accepts (wav, mp3, ogg/opus, flac); the request-body limit (a 12.8 MB base64 body) | ≈ 30 calls with 5 s clips plus one large body, < $0.20 |
| T2.1-92 | Real `/api/v1/audio/transcriptions` calls: Arabic / `ar-EG`, `diarize`, `keyterms`, real-time factor for `scribe-v2`, `scribe-v3`, `nova-3`, `mai-transcribe-2.5` | ≈ 12 calls on a 30 s synthetic clip, < $0.05 |
| T2.3-90 | `strictSchema()` output of `ExtractResult`, `IntentResult` and `WhenSpecWire` accepted by OpenAI (Azure), Anthropic (Vertex) and Gemini (Vertex) under `strict: true` | ≈ 9 calls, < $0.05 |
| T3.4-90 | Effect of `data_collection: "deny"` on owner routing (`GET /api/v1/models/user` with the key); audio input on mimo's strict endpoints | 2 calls, < $0.01 |

Synthetic speech for the audio checks can be made locally (for example `espeak-ng -v ar`); no real voice is needed.

## 7. Sources

- OpenRouter lists: [models](https://openrouter.ai/api/v1/models), [ZDR endpoints](https://openrouter.ai/api/v1/endpoints/zdr),
  [transcription models](https://openrouter.ai/api/v1/audio/transcriptions/models), [providers](https://openrouter.ai/api/v1/providers),
  [API description](https://openrouter.ai/openapi.json)
- OpenRouter guides: [zero data retention](https://openrouter.ai/docs/guides/features/zdr),
  [provider selection](https://openrouter.ai/docs/guides/routing/provider-selection),
  [model fallbacks](https://openrouter.ai/docs/guides/routing/model-fallbacks),
  [prompt caching](https://openrouter.ai/docs/guides/best-practices/prompt-caching),
  [reasoning tokens](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens),
  [audio](https://openrouter.ai/docs/guides/overview/multimodal/audio),
  [limits](https://openrouter.ai/docs/api/reference/limits),
  [errors](https://openrouter.ai/docs/api/reference/errors-and-debugging)
