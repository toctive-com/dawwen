# Workspace scope and `set_scope`

The active scope is which business a device is looking at ([E4 F4.1](plan/features/E4-organization.md) Behaviors 4–6).
This note says what the scope is, where it is kept, what it scopes, and how the `set_scope` client directive of
`workspaces.switch` reaches it. The help page for owners is
[Businesses and switching](help/en/businesses-and-switching.md).

## The values

```ts
// @dawwen/core/workspaces
type ActiveScope = { kind: 'workspace'; id: string } | { kind: 'portfolio' };
```

- **A workspace** (`kind: 'workspace'`): one business, by its real id. Views show its rows only.
- **The portfolio** (`kind: 'portfolio'`, `PORTFOLIO_SCOPE`): every business. It is the scope after install and the
  fallback for a scope that cannot be shown. The app calls it "كل الشركات / All businesses".
- **Personal** is not a third kind of scope. It is a workspace (`workspaces.kind = 'personal'`) and is chosen as
  `{ kind: 'workspace', id }` like any other. Every tenant has exactly one, and it can never be archived or deleted
  (`E_WORKSPACE_PERSONAL_LOCKED`), so a scope on Personal never falls back.
- **An archived workspace** is never the scope that views use. If the stored scope names a workspace that is archived,
  deleted or not on this device yet, `scopeOf()` returns the portfolio. The stored value is kept, so restoring the
  workspace brings the scope back. A workspace this device created and the server merged into another (02 §3.4 rule 11)
  is followed to the server's id through `local_id_remap`.

`activeScopeSchema` in `@dawwen/core/workspaces` validates a scope wherever one crosses a boundary.

## Where it lives

The scope is **device-local**: the `active_scope` key of `local_kv`, a local-only table of `@dawwen/sync/client`
(`DEVICE_VALUES`). It is never synced or uploaded, so the phone can be on one business while the desktop shows the
portfolio.

- Screens read it with `useActiveScope()`, which returns `{ scope, isLoading, setScope }`. It is live: it changes with
  a switch on this device, and falls back to the portfolio when another device archives the workspace.
- Code outside React reads it with `readActiveScope(tx)` (`ACTIVE_SCOPE_QUERY` + `scopeOf()`).
- Only `setScope(scope)` writes it (`SyncClient.setDeviceValue('active_scope', scope)`). It throws when signed out.
  The header switcher (`apps/mobile/src/workspaces/scope-switcher.tsx`), its keys `Ctrl/Cmd+0…9`
  (`switch-keys.ts`) and `applyClientAction` all go through it.

## What it scopes

The scope decides what a device **shows** and where a new capture **starts**. It never moves or rewrites data.

| Reads and writes | Scoped? |
| --- | --- |
| Views (lists, boards, calendars: F4.5) | Yes. A view adds `scopeFilter(scope, 'items.workspace_id')` to its `WHERE`: `workspace_id = ?` for a workspace, `1` for the portfolio. The column name is code, never input. |
| Quick capture's "Goes to" pill | Starts on the scope's workspace (AI mode `workspace_hint_id`); the portfolio starts on "Dawwen decides" (null hint). A pick in the pill is for that capture only and does not change the scope. |
| Voice captures | Yes, once T4.1-07 lands: `captures.workspace_hint_id` is stamped from the scope **at record start**, and switching mid-recording does not change it (F4.1-AC4). The hint is a prior for routing (+0.2, F2.6), not an override. |
| Agent conversation | `agent_conversations.workspace_id` (NULL = portfolio). Workspace-scoped tools default to it; a write that touches another workspace, or several, escalates with `cross_workspace` (F3.2 Behavior 4). |
| Nudges, reminders, the daily plan | No. They are portfolio by nature. |
| Commands | No. Every command names its workspace explicitly; the scope is not read on the write path. |

## The `set_scope` directive

A tool that changes only what a device shows is a `read` that returns a client directive instead of writing data.
The envelope is `clientActionSchema` in `@dawwen/core/client-action`:

```ts
type ClientAction = { type: 'set_scope'; scope: ActiveScope };
// open_view joins with views.open (F4.5, T4.5-11)
```

`workspaces.switch` (`packages/agent-tools/src/workspaces.ts`) is the only producer today:

| Switch result | `clientAction` | `ui` (`workspaceSwitchUiSchema`) |
| --- | --- | --- |
| `portfolio: true` | `{ type: 'set_scope', scope: { kind: 'portfolio' } }` | `null` |
| One live business found | `{ type: 'set_scope', scope: { kind: 'workspace', id } }` | `{ kind: 'switched', workspace }` |
| Archived business | `null`: nothing switches | `{ kind: 'unarchive_offer', workspace }` |
| Several matches (≤ 5) | `null` | `{ kind: 'choices', choices }` |
| No match, or a handle that is gone | `null` | `null` |

The executed outcome carries `clientAction` and `ui` with **real ids**. The model reads the same directive in the
projection, with handles (`W3`), never ids. The switch writes no row and no action group.

An archived business is an offer, not a switch: the agent asks, and only on a yes calls `workspaces.unarchive`
(risk `write`, one action group, undoable) and then `workspaces.switch` with the handle.

## Applying it

Two parties act on one executed `workspaces.switch` outcome.

**The runner** (server) keeps the conversation in step. It must apply `clientAction.set_scope` to
`agent_conversations.workspace_id` (a workspace → its id, the portfolio → `NULL`) in the turn's transaction, so the next
tool call of the same turn and later turns read the new workspace, and it sends the outcome's `clientAction` and `ui` to
the client with the tool result.

**The chat** (client) keeps the device in step. For each tool result it calls

```ts
import { applyClientAction } from '@dawwen/api-client';

const { setScope } = useActiveScope();
const result = await applyClientAction(outcome.clientAction, { setScope });
```

and renders `outcome.ui`. Choices (`kind: 'choices'`) are the chips of `WorkspaceChoices` in `@dawwen/ui`, whose
`onChoose` gives the chosen `workspace_id` for the chat to send back as the owner's answer. The unarchive offer asks
before anything is written.

`applyClientAction` never throws for what the server sent:

- `applied`: the handler ran.
- `ignored`: no directive, or a type this app does not know yet (a newer server). Nothing changes; the agent's answer
  still shows.
- `invalid`: a known type with a bad payload. Nothing changes.

A handler that fails does throw (the device refused the write), and the caller shows it, as the switcher does with
"The switch was not saved. The business is the same as before."

## Known gaps

- **The runner is not built.** The agent runner (T3.1-01) and durable turns (T3.1-17) do not exist yet, so nothing
  applies `set_scope` to `agent_conversations.workspace_id` today. When they land they must do it as described above.
- **The chat UI is not built.** The transport (T3.1-05) and the chat screen (T3.1-06) do not exist yet, so nothing
  calls `applyClientAction` or renders `WorkspaceChoices` in the app. Voice switching ("حوّلني على المطعم", F4.1-AC3)
  works end to end only once both exist; until then the owner switches by tap or keyboard.
- **Views are not scoped yet.** `scopeFilter()` is ready, and the views that use it come with F4.5.
- **Voice capture stamping** at record start is T4.1-07.
