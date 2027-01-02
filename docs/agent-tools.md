# Agent tools

A tool is what the assistant may call: a name, a zod input, a risk level and an ar/en preview in
`@dawwen/agent-tools/schema`, and the command or query it runs in `@dawwen/agent-tools`
([E3 F3.2](plan/features/E3-agent.md)). The canonical table of F3.2 Behavior 2 is the only place names and risk levels
are chosen. [Commands](commands.md) says how to add the command a write tool runs.

## Define the schema

```ts
export const completeItems = defineToolSchema({
  name: 'items.complete',
  description: 'Mark items as done. Pass the handles from items.list. e.g. «خلّص تاسك المورد»',
  input: z.strictObject({ item_ids: z.array(handleOf('item')).min(1).max(200) }),
  tier: 'write',
  risk: ({ item_ids }) => bulkAbove(item_ids.length),
  describe: ({ item_ids }, { t }) => t('tools.items.complete', { count: item_ids.length }),
  scope: 'workspace',
});
```

Add it to `TOOL_SCHEMAS`, and the tool to `TOOLS`, in the same change.

- **Description.** Concise English for the model, with at least one Arabic example of a request the tool serves,
  written as `e.g. «…»`. No Arabic outside the quotes, no UUID.
- **Entity arguments are handles** (Behavior 3a): an argument named `id`, `ids`, `…_id` or `…_ids` uses
  `handleOf(kind)` (`I12`, `W3`…), never `z.string()` or `z.uuid()`. The executor resolves handles to ids.
  Put a handle only in objects, arrays, `nullable()` and `optional()`: the executor does not look inside unions,
  records, tuples, defaults or pipes, and registry.test.ts fails on a tool that hides one there.
- **Strict schema.** Every field is required: use `nullable()`, a `none` enum value or `""` instead of `optional()`. No
  records, tuples or recursion ([03-ai](plan/03-ai.md) §5.3).

## The server half

`defineTool(schema, { command, args, project })` for a write, `defineTool(schema, { query, project })` for a read
(`packages/agent-tools/src/people.ts` has both kinds; `projects.ts` and `tags.ts` use `also`).

- **Args and queries get ids.** The executor resolves every `handleOf` argument through the conversation's handle map
  before `args` or `query` runs, in the call's transaction. The map is `agent_handles` of the call's conversation
  (`agentHandleMap`, 02 §2.9): numbers count per conversation and kind and are never reused, so a handle resolves in
  any later turn, on any replica. Tests may pass `TurnContext.handles = memoryHandleMap()` (from
  `@dawwen/agent-tools/testing`, never the main entry) instead. Nothing runs when an
  entity argument is refused, always with a hint and the argument's path:

  | The model passed | Error | Counted as |
  | --- | --- | --- |
  | a UUID, a title, another format, a handle of another kind | `unknown_handle` (`invalid_args` when other fields are wrong too) | `malformed_id` |
  | a well-formed handle this conversation never issued | `unknown_handle` | `hallucinated_ref` |
  | a handle whose entity was hard-purged since | `not_found` | — |

  The counts go to `dawwen.agent.entity_args` through `ExecutorDependencies.countEntityArgs` (the API passes
  `measure.agentEntityArgs`). A `write`/`bulk` call that names a handle first shown in a tainted result asks the owner
  (escalation `tainted`).
- **Projections name entities with `entityRef(kind, id)`.** The executor shows the model each as its handle (`P3`),
  issued on first sight (tainted when the turn is), so a result holds no UUID. Leave out what never goes to a model: phones, emails and WhatsApp
  ids (03-ai §7.4) are at most `has_phone`.
- **Args may read, and may run more than one command.** `args(input, context)` may be async and read rows with
  `context.get` / `context.find` before the commands run (the tag of a name, the end of a list); the commands still
  lock and check what they need. It returns the calls of the call's one action group, in order: arguments of `command`,
  or `callOf(other, args)` for a command listed in `also` (`projects.update` sets the status with `project.setStatus`
  after the fields; `tags.apply` runs `tags.create` first for a tag that is not there). The registry checks every
  command of `also` like `command`. A `CommandError` thrown by `args` is the model's refusal, like a command's.
- **The card.** `card(context, input)` is what the confirmation card shows besides the preview when a call is held,
  read after the dry run: the similar people of a new person (D-050), the items a project takes to another business
  (`projects.move`, F4.2-AC3). Ids stay ids there: the card is the owner's, not the model's.
- **Always asking.** A write that the owner confirms whatever its arguments (`people.create`, D-050) sets
  `confirm: { escalation }`: the call is held with that escalation. An approved call runs like any other.

## The SSE events

`toolEventsOf(call, outcome)` gives the `tool.call` and `tool.result` events of a call (02 §4.3; schemas in
`@dawwen/core`): the top-level `args` and `result` are what the model sent and read, with handles; `ui` holds the
entities behind the handles of that one event (`{handle, kind, id}`) and, for `tool.call`, the resolved arguments, for
chips and deep links. The client never gets the conversation's whole map.

## The export

`exportTools` of `@dawwen/ai` turns every tool into what the model is offered: the wire name (`.` becomes `__`:
`items.complete` is `items__complete`, and `toolOfWireName` maps a called name back), the description and the strict
JSON Schema of the arguments. It throws with every problem of every tool at once.

Run `pnpm tool-schemas` after changing a tool. It writes the export to `packages/ai/tool-schemas.json`, so review shows
what the model sees; `pnpm check` fails when a tool does not export or lint, or when the file is out of date. Which
tools form the native core array and its token budget are T3.2-90.
