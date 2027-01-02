// SPDX-License-Identifier: AGPL-3.0-only
// The client directive of an agent tool result (E3 F3.2 catalog, `client_action`): a read tool that changes only what a
// device shows, never data, says so here and the client applies it. One envelope for every such tool, in core because
// the server (`@dawwen/agent-tools`) writes it and the client (`@dawwen/api-client`) reads it, and core is the package
// both may import (02-architecture §1 rule 1). `set_scope` comes with `workspaces.switch` (E4 F4.1 Behavior 5,
// T4.1-09); `open_view` joins with `views.open` (F4.5, T4.5-11).
import { z } from 'zod';
import { activeScopeSchema } from '../workspaces.js';

export const clientActionSchema = z.discriminatedUnion('type', [
  /** Sets the device's `activeScope` (F4.1 Behavior 4) to a workspace or the portfolio. */
  z.strictObject({ type: z.literal('set_scope'), scope: activeScopeSchema }),
]);

/** What a device does after a tool result. Real ids: the model reads the same directive with handles. */
export type ClientAction = z.infer<typeof clientActionSchema>;

export type ClientActionType = ClientAction['type'];
