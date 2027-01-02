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
- **Strict schema.** Every field is required: use `nullable()`, a `none` enum value or `""` instead of `optional()`. No
  records, tuples or recursion ([03-ai](plan/03-ai.md) §5.3).

## The server half

`defineTool(schema, { command, args, project })` for a write, `defineTool(schema, { query, project })` for a read
(`packages/agent-tools/src/people.ts` has both kinds).

- **Args and queries get ids.** The executor resolves every `handleOf` argument through the conversation's `HandleMap`
  (`TurnContext.handles`) before `args` or `query` runs; a handle the conversation never gave is refused as
  `unknown_handle` with the argument's path, and nothing runs. The map of `agent_handles` is T3.2-20;
  `memoryHandleMap()` stands in until then and in tests.
- **Projections name entities with `entityRef(kind, id)`.** The executor shows the model each as its handle (`P3`),
  issued on first sight, so a result holds no UUID. Leave out what never goes to a model: phones, emails and WhatsApp
  ids (03-ai §7.4) are at most `has_phone`.
- **Always asking.** A write that the owner confirms whatever its arguments (`people.create`, D-050) sets
  `confirm: { escalation, card }`: the call is held with that escalation, and the held outcome carries `card(context,
  input)`, read after the dry run, for the confirmation card (ids stay ids there: the card is the owner's, not the
  model's). An approved call runs like any other.
- **Client directives.** A read that changes only what the device shows sets `clientAction(result, input)`: the
  executed outcome carries it as `clientAction`, with real ids, and the model reads the same directive in the
  projection, with handles. The envelope is `clientActionSchema` of `@dawwen/core` (`set_scope` today; `open_view`
  joins with `views.open`). On the device, `applyClientAction(directive, handlers)` of `@dawwen/api-client` applies it
  (`set_scope` → `useActiveScope().setScope`) and ignores a type from a newer server. `workspaces.switch` is the example
  (`packages/agent-tools/src/workspaces.ts`).
- **What the screens show.** `ui(result, input)` is the outcome's `ui`: what a chat shows besides the text, with real
  ids, such as the choices of `workspaces.switch` (`workspaceSwitchUiSchema` of `@dawwen/core`) that
  `WorkspaceChoices` of `@dawwen/ui` renders as chips.
- **A deleted conversation workspace.** Every call is refused as `not_found` when the conversation's workspace is
  gone, except a read with `runsWithoutWorkspace: true` (`workspaces.list`, `workspaces.switch`), which runs in the
  portfolio so the owner can leave it.

## The export

`exportTools` of `@dawwen/ai` turns every tool into what the model is offered: the wire name (`.` becomes `__`:
`items.complete` is `items__complete`, and `toolOfWireName` maps a called name back), the description and the strict
JSON Schema of the arguments. It throws with every problem of every tool at once.

Run `pnpm tool-schemas` after changing a tool. It writes the export to `packages/ai/tool-schemas.json`, so review shows
what the model sees; `pnpm check` fails when a tool does not export or lint, or when the file is out of date. Which
tools form the native core array and its token budget are T3.2-90.
