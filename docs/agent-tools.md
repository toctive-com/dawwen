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

## The export

`exportTools` of `@dawwen/ai` turns every tool into what the model is offered: the wire name (`.` becomes `__`:
`items.complete` is `items__complete`, and `toolOfWireName` maps a called name back), the description and the strict
JSON Schema of the arguments. It throws with every problem of every tool at once.

Run `pnpm tool-schemas` after changing a tool. It writes the export to `packages/ai/tool-schemas.json`, so review shows
what the model sees; `pnpm check` fails when a tool does not export or lint, or when the file is out of date. Which
tools form the native core array and its token budget are T3.2-90.
