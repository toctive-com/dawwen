# Add a task key to Settings

Every AI call runs under a task key such as `extract.items` ([ai-models.md](ai-models.md)). Settings → AI models shows one
row per key, so a new key reaches the screen, the API and the owner's overrides from one list. This page is what to
change, in order, and what the checks catch when a step is missed. The user's side of the screen is
[Choosing models](help/en/choosing-models.md).

## 1. The registry

Add the key to `TASKS` in `packages/ai/src/registry/defaults.ts`:

```ts
'summarize.thread': task({
  latency: 'L2',                 // L0 interactive … L3 within a day; sets the timeout
  requires: ['structured'],      // capabilities every model of the chain must have
  limits: [6000, 500, 0.01],     // tokens in, tokens out, USD per call
  chain: chain(FLASH_LITE, [LUNA], 'greedy'), // primary, up to three fallbacks, budget fallback
}),
```

- The key is lower case, with a dot between a family and a name (`^[a-z]+(?:\.[a-z_]+)+$`, checked by the command
  `ai.setTaskConfig`).
- Optional fields: `params` (default `{ reasoning: 'off' }`), `promptVersion` (default `'1'`), `hedge`, `batchable`,
  `untrustedInput` (the task reads text other people wrote) and `commitParams`. `TaskDef` in `registry/types.ts` says
  what each does.
- The budget fallback is a model or `greedy`, `template` or `pause` (never `pause` for a stage of a capture).
- Add the key to the tables of [03-ai](plan/03-ai.md) §1.2, §5.5 and §8.6 in the same PR, with the reasons for the
  chain.

`TASK_KEYS` is derived from `TASKS`, and everything below reads it: `resolveTask`, the server variables
(`DAWWEN_AI__SUMMARIZE_THREAD__MODEL`, …), `GET /v1/ai/config`, the `task_key` enum of `PUT /v1/ai/config`, the `?task=` filter
of `GET /v1/ai/models` and the schema of `EVAL_SCORES`.

`packages/ai/src/registry/defaults.test.ts` then checks the chain against the catalog snapshot: every model exists, has
no announced end and has every capability of `requires`; the highest cost of a call fits `limits`; the context fits the
tokens in and out; the primary and the fallbacks come from at least two vendors; an `untrustedInput` task does not
require `tools`; a `batchable` task's primary offers batch. `client.test.ts` checks that the task's price limit keeps its
default models. If a default model is missing from the snapshot, run `pnpm ai:catalog` first.

## 2. The budget

Decide what the task does at 80 % of the month's AI budget (03-ai §8.2). A generative L2 or L3 task that may run on its
budget fallback from then on goes into `DEGRADED_TASKS`, a task that pauses into `PAUSED_FROM_DEGRADED`, both in
`packages/ai/src/budget/policy.ts`. Every other task runs as configured until 100 %. `policy.test.ts` runs the ladder
over every key.

## 3. The prompt

A task with a prompt gets `packages/ai/prompts/<key>/v1.md`, its output schema in `packages/ai/src/schemas` and
recorded fixtures (see [Prompts](ai-models.md#prompts)). `template.test.ts` fails on a prompt folder that is not a task
key and, for a task with a folder, on a `promptVersion` that has no file. The settings screen shows the version read-only.

## 4. The label and purpose

The screen names each task with two messages of the `ai_models` namespace, keyed by the task key with `_` for `.`:

```json
"task.summarize_thread": "Thread summary",
"purpose.summarize_thread": "A short summary of a long thread.",
```

Add both to `packages/i18n/catalogs/en/ai_models.json` and `catalogs/ar/ai_models.json` (the Arabic in the app's
Egyptian wording, [i18n.md](i18n.md#arabic-wording-d-061-d-034)) and run `pnpm i18n`. The screen builds the key with
`taskKeyName()` (`apps/mobile/src/settings/ai-models/model.ts`), whose type follows `TaskKey`, so a missing message fails
`pnpm typecheck` in `apps/mobile`.

A task whose `requires` has `audio_in` or `audio_out` is a speech task: the screen shows its models with their route
(`openrouter:…`, `elevenlabs:…`), and one with `audio_out` also shows the voice cost rule (D-105). Nothing else is
needed for that.

## 5. The API contract

The `task_key` enum of the API comes from `TASK_KEYS`, so the OpenAPI document and the typed client change with it. Run
`pnpm api-client` and commit `packages/api-client/src/schema.gen.ts`; CI runs `pnpm check:api-client`. The app reads the
task list from the server and needs no other change.

## 6. Tests

- `apps/mobile/e2e/ai-models.spec.ts` counts the rows of the task list (`TASKS`): raise it by one.
- `apps/api/src/ai-config/ai-config.integration.test.ts` counts `TASK_KEYS` itself and needs no change.
- Run the tests of `packages/ai`, `apps/api` (`ai-config`) and `apps/mobile` (`ai-models`).

## 7. The eval score

A new key has no entry in `EVAL_SCORES` (`packages/ai/src/registry/eval-scores.ts`), so each of its models is "Not
evaluated" in the picker, and saving one asks the owner to confirm (F0.9 AC 3). The score is added in the PR that merges
the task's first eval baseline (03-ai §6.5), never by hand.

## What is not needed

- **No migration.** `ai_task_config` keeps `task_key` as text with one row per tenant and key, written only when the owner
  saves a change.
- **No sync change.** The configuration is server-side and never synced; the screen reads it online.
- **No agent tool.** AI configuration is owner-only and never an agent tool (03-ai §7.1 tier T4).

## Rename or remove a key

The server lists and reads only the keys of `TASK_KEYS`, so the rows of a removed or renamed key in `ai_task_config` are
no longer read, and the owner's choice for it is lost. To keep it, move the rows to the new key in a migration. Remove
the key's messages, prompt folder and eval scores with it; `template.test.ts` fails on a prompt folder left behind and
the schema of `EVAL_SCORES` on a score left behind.
