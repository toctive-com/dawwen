# OpenRouter catalog snapshot (2026-12-23, from https://openrouter.ai/api/v1/models)

Prices in USD per 1M tokens. Limited to the chat models that 03-ai names (defaults, fallbacks, budget fallbacks, ZDR
candidates and bake-off candidates). Taken without an API key for T0.9-93, T2.1-91 and T3.4-90; the full
analysis is in [openrouter-zdr-caching-2026-12-23.md](openrouter-zdr-caching-2026-12-23.md).

`cache r/w` = `input_cache_read` / `input_cache_write` (5-minute write unless noted). `audio` = `pricing.audio` (audio
input). `reasoning` = the catalog's `reasoning` object: `mandatory` and the lowest accepted level. `strict ZDR` = providers
with an endpoint in `GET /api/v1/endpoints/zdr` whose `safety_retention` is `false`.

| id | in | out | cache r/w | audio | ctx | input | reasoning | strict ZDR |
|---|---|---|---|---|---|---|---|---|
| google/gemini-3.8-flash | 0.825 | 4.125 | 0.0825 / 0.04167 | 0.825 | 1048576 | text+image+video+file+audio | mandatory, lowest `low` | none |
| google/gemini-3.5-flash-lite | 0.3 | 2.5 | 0.03 / 0.08333 | 0.3 | 1048576 | text+image+video+file+audio | mandatory, lowest `minimal` | none |
| google/gemini-3.1-flash-lite | 0.25 | 1.5 | 0.025 / 0.08333 | 0.5 | 1048576 | text+image+video+file+audio | optional, lowest `none` | none |
| google/gemini-4-hydrogen | 1.5 | 7.5 | 0.075 /  | 1.5 | 1048576 | audio+file+image+text+video | mandatory, lowest `low` | none |
| qwen/qwen3.8-omni-flash | 0.15 | 0.47 | 0.016 /  |  | 1000000 | text+image+audio+video | optional, max_tokens only | none |
| qwen/qwen3.8-flash | 0.15 | 0.47 | 0.016 / 0.2 |  | 1000000 | text+image+video | optional, max_tokens only | none |
| xiaomi/mimo-v2.6-flash | 0.14 | 0.28 | 0.0028 /  |  | 1048576 | text+image+video+audio | optional, no levels listed | DeepInfra, Featherless, Inworld |
| meta/muse-ember-1.1 | 0.07 | 0.35 | 0.002 /  |  | 1048576 | text+image+video+file+audio | mandatory, lowest `minimal` | none |
| openai/gpt-audio-mini | 0.6 | 2.4 |  | 0.6 (out 2.4) | 128000 | text+audio | n/a; ends 2027-01-20 | none |
| openai/gpt-audio | 2.5 | 10 |  | 32 (out 64) | 128000 | text+audio | n/a; ends 2027-01-20 | none |
| anthropic/claude-haiku-5.5 | 0.1 | 0.5 | 0.01 / 0.125 (1 h: 0.2) |  | 1000000 | text+image+file | optional, lowest `none` | Amazon Bedrock, Google |
| anthropic/claude-sonnet-5.5 | 2 | 10 | 0.1 / 2.5 (1 h: 4) |  | 1000000 | text+image+file | mandatory, lowest `low` | Amazon Bedrock, Google |
| openai/gpt-6-luna | 0.1 | 0.5 | 0.01 / 0.125 |  | 1050000 | file+image+text | optional, lowest `none` | Azure |
| openai/gpt-6.1-terra | 1 | 5 | 0.05 / 1.25 |  | 1050000 | file+image+text | optional, lowest `none` | Azure |
| openai/gpt-6.2-sol | 2 | 10 | 0.1 / 2.5 |  | 1050000 | file+image+text | mandatory, lowest `low` | none |
| openai/gpt-6.2-sol-pro | 2 | 10 | 0.1 / 2.5 |  | 1050000 | file+image+text | mandatory, lowest `low` | none |
| deepseek/deepseek-v4.1-flash | 0.13 | 0.59 | 0.002 /  |  | 1048576 | text+image | optional, lowest `none` | BaseTen, Cohere, CoreWeave, Crusoe, DeepInfra, DigitalOcean, Fireworks, InferenceNet, Modal, Parasail, Reka, Relace, River, Together, Wafer |
| mistralai/mistral-5-flash | 0.084 | 0.24 | 0.01 /  |  | 1048576 | text+image | mandatory, lowest `low` | Mistral |
| mistralai/mistral-large-4-0 | 0.7 | 2.1 | 0.07 /  |  | 1048576 | text+image | optional, lowest `none` | Mistral |
