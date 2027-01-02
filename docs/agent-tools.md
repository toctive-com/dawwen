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
  owner: 'F3.2',
  milestone: 'M2',
});
```

Add it to `TOOL_SCHEMAS`, and the tool to `TOOLS`, in the same change.

- **The catalog row.** `name`, `tier`, `owner` (the first feature of "Owner feature") and `milestone` are those of the
  tool's row in the F3.2 table; a new tool adds its row in the same change. `pnpm tool-catalog` checks the registry
  against the table and writes the reference, [docs/dev/tools.md](dev/tools.md); `pnpm check` fails when a registered
  tool has no row or differs from it in any of the four, when the reference is out of date, or when a feature doc
  names a tool by a name a row retired ("was `tags.add`") outside a rename note. A row with no tool yet is a later
  task's. A row gives one risk for all its tools or one per tool (`read / write / write`); escalations go in brackets.

- **Description.** Concise English for the model, with at least one Arabic example of a request the tool serves,
  written as `e.g. «…»`. No Arabic outside the quotes, no UUID.
- **Entity arguments are handles** (Behavior 3a): an argument named `id`, `ids`, `…_id` or `…_ids` uses
  `handleOf(kind)` (`I12`, `W3`…), never `z.string()` or `z.uuid()`. The executor resolves handles to ids.
- **Strict schema.** Every field is required: use `nullable()`, a `none` enum value or `""` instead of `optional()`. No
  records, tuples or recursion ([03-ai](plan/03-ai.md) §5.3).

## The server half

`defineTool(schema, { command, args, project })` for a write, `defineTool(schema, { query, project })` for a read
(`packages/agent-tools/src/people.ts` has both kinds; `projects.ts` and `tags.ts` use `also`).

- **Args and queries get ids.** The executor resolves every `handleOf` argument through the conversation's `HandleMap`
  (`TurnContext.handles`) before `args` or `query` runs; a handle the conversation never gave is refused as
  `unknown_handle` with the argument's path, and nothing runs. The map of `agent_handles` is T3.2-20;
  `memoryHandleMap()` stands in until then and in tests.
- **Projections name entities with `entityRef(kind, id)`.** The executor shows the model each as its handle (`P3`),
  issued on first sight, so a result holds no UUID. Leave out what never goes to a model: phones, emails and WhatsApp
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
