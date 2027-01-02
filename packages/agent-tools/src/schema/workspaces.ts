// SPDX-License-Identifier: AGPL-3.0-only
// The workspace tools of the agent, client half (E3 F3.2 Behavior 2 rows `workspaces.*`, E4 F4.1 Behaviors 5-6,
// T4.1-09): list the businesses, switch what the device shows (a read: client state only, no action group), and
// unarchive the business the owner named when it is archived (the unarchive offer, risk `write`).
import { WORKSPACE_NAME_MAX } from '@dawwen/core';
import { z } from 'zod';
import { defineToolSchema } from './define.js';
import { handleOf } from './handle.js';

export const listWorkspacesSchema = defineToolSchema({
  name: 'workspaces.list',
  description:
    "List the owner's businesses in their order, with their handles, other names and which one is active. " +
    'Archived ones only when asked. e.g. «عندي كام شركة؟»',
  input: z.strictObject({
    include_archived: z.boolean().describe('True to list archived businesses too'),
  }),
  tier: 'read',
  describe: (_input, { t }) => t('tools.workspaces.list'),
  scope: 'tenant',
  owner: 'F4.1',
  milestone: 'M2',
});

/** What `workspaces.switch` was asked to show, for its preview. */
export const switchTargetOf = ({
  portfolio,
  name,
}: {
  portfolio: boolean;
  name: string | null;
}): 'portfolio' | 'named' | 'chosen' =>
  portfolio ? 'portfolio' : name === null ? 'chosen' : 'named';

export const switchWorkspaceSchema = defineToolSchema({
  name: 'workspaces.switch',
  description:
    'Show one business, or all of them, on the owner’s device. Give the name as said, or the handle of a business ' +
    'the owner chose, or portfolio. Changes no data. When names are close it returns choices to ask about; when the ' +
    'business is archived it returns an offer to unarchive it. e.g. «حوّلني على المطعم», «وريني كل الشركات»',
  input: z
    .strictObject({
      name: z
        .string()
        .trim()
        .min(1)
        .max(WORKSPACE_NAME_MAX)
        .nullable()
        .describe('The business as the owner said it, or null'),
      workspace_id: handleOf('workspace')
        .nullable()
        .describe('The business the owner chose from a list, or null'),
      portfolio: z
        .boolean()
        .describe('True for all businesses; then name and workspace_id are null'),
    })
    .refine(
      ({ name, workspace_id, portfolio }) =>
        [name !== null, workspace_id !== null, portfolio].filter(Boolean).length === 1,
      { message: 'give exactly one of name, workspace_id or portfolio' },
    ),
  tier: 'read',
  describe: (input, { t }) =>
    t('tools.workspaces.switch', { target: switchTargetOf(input), name: input.name ?? '' }),
  scope: 'tenant',
  owner: 'F4.1',
  milestone: 'M2',
});

export const unarchiveWorkspaceSchema = defineToolSchema({
  name: 'workspaces.unarchive',
  description:
    'Bring back an archived business, with its items, once the owner agreed to the offer of workspaces.switch. ' +
    'e.g. «أيوه رجّع المطعم»',
  input: z.strictObject({ workspace_id: handleOf('workspace') }),
  tier: 'write',
  describe: (_input, { t }) => t('tools.workspaces.unarchive'),
  scope: 'tenant',
  owner: 'F4.1',
  milestone: 'M2',
});

export const WORKSPACE_TOOL_SCHEMAS = [
  listWorkspacesSchema,
  switchWorkspaceSchema,
  unarchiveWorkspaceSchema,
] as const;
