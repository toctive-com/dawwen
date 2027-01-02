// SPDX-License-Identifier: AGPL-3.0-only
// The client side of the agent's `client_action` directive (E3 F3.2 catalog; E4 F4.1 Behavior 5, T4.1-09): a tool
// result that changes what this device shows, never data. `set_scope` of `workspaces.switch` sets `activeScope`, so
// "افتحلي شغل النور" always changes the visible scope. The agent transport (T3.1-05) gives each tool result's directive
// here; the app binds the handlers to its stores (`useActiveScope().setScope` of `@dawwen/sync/client`).
// The subpath, not the root of core: the root would bring all of core into the first web route (web budgets).
import { type ClientActionType, clientActionSchema } from '@dawwen/core/client-action';
import type { ActiveScope } from '@dawwen/core/workspaces';
import { z } from 'zod';

/** What the app does for each directive. */
export interface ClientActionHandlers {
  setScope: (scope: ActiveScope) => Promise<void>;
}

/**
 * `applied`: the handler ran. `ignored`: a directive this app does not know, from a newer server, or none at all;
 * nothing changes. `invalid`: a known type with a malformed payload; nothing changes.
 */
export type ClientActionResult =
  | { status: 'applied'; type: ClientActionType }
  | { status: 'ignored' }
  | { status: 'invalid'; type: ClientActionType };

const KNOWN = new Set<string>(clientActionSchema.options.map((option) => option.shape.type.value));
const typed = z.object({ type: z.string() });

/**
 * Applies one directive of a tool result. Never throws for what the server sent: a newer server may send a type this
 * app does not know yet, and the answer of the agent must still show. A failing handler does throw: the store of this
 * device refused, and the caller shows it.
 */
export async function applyClientAction(
  directive: unknown,
  handlers: ClientActionHandlers,
): Promise<ClientActionResult> {
  if (directive === null || directive === undefined) return { status: 'ignored' };
  const type = typed.safeParse(directive).data?.type;
  if (type === undefined || !KNOWN.has(type)) return { status: 'ignored' };
  const known = type as ClientActionType;
  const action = clientActionSchema.safeParse(directive);
  if (!action.success) return { status: 'invalid', type: known };
  switch (action.data.type) {
    case 'set_scope':
      await handlers.setScope(action.data.scope);
      return { status: 'applied', type: 'set_scope' };
  }
}
