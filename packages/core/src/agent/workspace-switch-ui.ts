// SPDX-License-Identifier: AGPL-3.0-only
// What a chat shows of a `workspaces.switch` result besides the text (E3 F3.2 Behavior 3a "UI", E4 F4.1 Behaviors 5-6,
// T4.1-09): the business switched to, the archived one to offer back, or the choices to ask about as chips. Real ids,
// for the owner's screen, never for a model. The server writes it (`@dawwen/agent-tools`) and the chips read it
// (`WorkspaceChoices` of `@dawwen/ui`), so the shape lives here, in the package both import.
import { z } from 'zod';
import { workspaceColorSchema, workspaceIconSchema } from '../enums.js';

/** The most businesses one question offers. */
export const WORKSPACE_CHOICES_MAX = 5;

/** One business on a chip. No colour or icon of its own: the screen picks the default look (slate, briefcase/user). */
export const workspaceChipSchema = z.strictObject({
  workspace_id: z.uuid(),
  name: z.string().min(1),
  name_alt: z.string().nullable(),
  kind: z.enum(['business', 'personal']),
  color: workspaceColorSchema.nullable(),
  icon: workspaceIconSchema.nullable(),
  archived: z.boolean(),
});
export type WorkspaceChip = z.infer<typeof workspaceChipSchema>;

export const workspaceSwitchUiSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('switched'), workspace: workspaceChipSchema }),
  z.strictObject({ kind: z.literal('unarchive_offer'), workspace: workspaceChipSchema }),
  z.strictObject({
    kind: z.literal('choices'),
    choices: z.array(workspaceChipSchema).min(1).max(WORKSPACE_CHOICES_MAX),
  }),
]);
export type WorkspaceSwitchUi = z.infer<typeof workspaceSwitchUiSchema>;
