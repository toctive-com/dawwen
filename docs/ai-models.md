# AI models

Every use of AI is a **task** with a key, such as `extract.items`. `packages/ai` decides which model runs it. The reasons
for each choice are in [03-ai §1.2](plan/03-ai.md#12-task-catalog-with-seed-defaults).

## How a model is chosen

Each layer can change single fields of the one before it:

1. **Defaults**: `packages/ai/src/registry/defaults.ts`.
2. **Server**: environment variables, for example while a vendor is down. A wrong one stops the start.
3. **Tenant**: the table `ai_task_config`, which the settings screen will edit.
4. **One request**: only for evaluations and "Try this model".

| Variable | Value |
| --- | --- |
| `DAWWEN_AI__EXTRACT_ITEMS__MODEL` | `openai/gpt-6.1-terra` |
| `DAWWEN_AI__EXTRACT_ITEMS__FALLBACKS` | `anthropic/claude-haiku-5.5,openai/gpt-6-luna` (at most three) |
| `DAWWEN_AI__EXTRACT_ITEMS__PARAMS` | `{"reasoning":"low"}`; also `temperature` and `max_tokens` |

The name of the task is in capitals, with `_` for `.`.

```ts
const catalog = await startCatalogCache(db, env.DATABASE_URL, onError);
const tenant = await db.withTenant(scope, (tx) => readTenantOverride(tx, 'extract.items'));
const { task, problems } = resolveTask(
  'extract.items',
  { env: overrides['extract.items'], tenant: tenant?.override },
  { catalog: catalog.current(), now },
);
```

`task.models` is the order in which to try the models. A model that does not exist, has ended or cannot do the task is left
out and listed in `problems`. Log them, and raise an alert for `default_chain_used` and `default_chain_unchecked`.

Privacy is not a setting here: which models may see other people's content is decided in code (03-ai §7.5).

## Ask a model

```ts
const ai = createAiClient({ apiKey, catalog: catalog.current, log: createUsageLog(db), onError });
const { output } = await ai.chat({
  task,
  tenantId,
  thirdParty: capture.provenance === 'external',
  messages,
  output: { name: 'items', schema: itemsSchema },
});
```

- `thirdParty` says whether the messages have content of other people or sensitive facts. Then only providers that keep
  nothing get them. Providers that store or train on data are never used.
- `output` is a zod schema. Use `nullable()`, not `optional()`, and no records, tuples or recursion. Limits such as `max()`
  reach the model as words, because not every provider accepts them, and zod checks them in the answer. Keep to 16 fields
  that are nullable or a union, strict tools included: with more, Anthropic's models are left out of the chain. If an answer does not fit, the model gets one chance to
  correct it, and then the next model is asked.
- `onText` makes it a stream. Once text has arrived, no other model is asked.
- `signal` stops the call. `tools`, `session`, `subject`, `commit` and `escalation` are described in the code.
- It throws an `AiError` with a `code`, and never quotes what was sent or answered.

Some models cannot stop thinking. With `reasoning: "off"` they get their lowest level, which costs some tokens.

Every request adds one row to `ai_usage`: the model, tokens, cost, time and outcome, but no content. When a call breaks off,
its cost is added some seconds later. An empty `cost_usd` means that it is not known.

The client was built from OpenRouter's documentation. It has not been tried with a real key yet (T0.9-93).

## Prompts

A prompt is a file: `packages/ai/prompts/<task>/v<version>.md`. Its frontmatter names the `task`, the `version`, the
output `schema` and a `changelog` line; its body is the system prompt, in English with Arabic examples, with named slots
such as `{{workspaces}}`. The version in `defaults.ts` (`promptVersion`) picks the file, and every `ai_usage` row records
it. Change a prompt by adding the next version, never by editing a released one.

```ts
const prompt = loadPrompt('route.workspace', '1');
const system = renderPrompt(prompt, { workspaces, projects, recent_corrections });
```

`renderPrompt` throws when a slot has no value or a value has no slot, and it does not look for slots in the values, so a
note cannot add one. The model never sees an id: the context builders in `packages/pipeline/src/context` give entities
short handles (`W1`, `J3`) and map the answer back, and an unknown handle becomes `null` with confidence 0. Text that
someone else wrote goes into an `<external_content id="…">` block with a random boundary and only to providers that keep
nothing.

Output schemas are in `packages/ai/src/schemas`. Recorded answers for the unit tests are in
`packages/ai/prompts/<task>/fixtures/v<version>.json`, with `"synthetic": true` while they are written by hand rather than
recorded from a model. They hold no personal data (`pnpm check:fixtures`). Tests replay them through the client with no
network. A change under `prompts/`, `src/schemas/` or `packages/pipeline/src/context/` runs the AI smoke eval
(`pnpm check:eval-paths`).

| Task | Prompt | Schema | Context | Fixtures |
| --- | --- | --- | --- | --- |
| `route.workspace` | v1 | `RouteResult` (`schemas/route.ts`) | `renderRouteRequest`, `resolveRouteAnswer` | 18 cases, synthetic |

## The catalog

The table `ai_model_catalog` lists OpenRouter's models: abilities, price, levels of thinking, context, zero retention and announced end. It
belongs to the system tenant, and every tenant reads it. `pnpm db:migrate` loads `packages/ai/catalog.snapshot.json`;
newer rows stay as they are.

Run `pnpm ai:catalog` to update the file. It needs no key. Then run the tests of `packages/ai`: they fail when a default
model is gone, has an announced end, cannot do its task or costs more than the limit of the task.

## Add a task

Add it to `TASKS` in `defaults.ts` and to the tables in 03-ai §1.2, §5.5 and §8.6. The tests check the rest.
