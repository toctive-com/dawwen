// SPDX-License-Identifier: AGPL-3.0-only
// The project tools of the agent, client half (E3 F3.2 Behavior 2 rows `projects.*`, E4 F4.2 Behavior 1, T4.2-11): list
// the projects of the businesses, start one, edit or close one (archiving is bulk), and move one with all its items to
// another business (bulk: the card shows how many items go, F4.2-AC3).
import { PLACE_NAME_MAX, projectStatusSchema } from '@dawwen/core';
import { z } from 'zod';
import { defineToolSchema } from './define.js';
import { handleOf } from './handle.js';
import type { Risk } from './risk.js';

/** The most projects one list returns. */
export const PROJECTS_LIST_LIMIT = 50;
/** The longest description the agent writes on a project: what the owner dictated, not a document. */
export const PROJECT_DESCRIPTION_MAX = 2000;
/** The statuses `projects.list` shows when the call names none: the projects still under way. */
export const OPEN_PROJECT_STATUSES = ['active', 'paused'] as const;

const name = z.string().trim().min(1).max(PLACE_NAME_MAX);
const day = z.iso.date();

export const listProjectsSchema = defineToolSchema({
  name: 'projects.list',
  description:
    'List projects with their handles, business, status, group and how many items are open and done. ' +
    'e.g. «إيه المشاريع اللي شغالين عليها في المطعم؟»',
  input: z.strictObject({
    workspace_id: handleOf('workspace')
      .nullable()
      .describe('Only the projects of this business, or null for every business'),
    statuses: z
      .array(projectStatusSchema)
      .min(1)
      .nullable()
      .describe('active, paused, done or archived; null for active and paused'),
  }),
  tier: 'read',
  describe: (_input, { t }) => t('tools.projects.list'),
  scope: 'tenant',
  owner: 'F4.2',
  milestone: 'M2',
});

export const createProjectSchema = defineToolSchema({
  name: 'projects.create',
  description:
    'Start a project in a business. It goes to the end of the list of that business. ' +
    'e.g. «اعمل مشروع افتتاح فرع التجمع في المطعم»',
  input: z.strictObject({
    workspace_id: handleOf('workspace')
      .nullable()
      .describe("The business, or null for this conversation's business"),
    name: name.describe('The name as the owner said it'),
    description: z
      .string()
      .trim()
      .max(PROJECT_DESCRIPTION_MAX)
      .nullable()
      .describe('What it is about, or null'),
    target_date: day.nullable().describe('The day it should be done by, as YYYY-MM-DD, or null'),
  }),
  tier: 'write',
  describe: ({ name }, { t }) => t('tools.projects.create', { name }),
  scope: 'workspace',
  owner: 'F4.2',
  milestone: 'M2',
});

/** The fields of `projects.update` that `project.update` writes: null keeps a field. */
export const PROJECT_UPDATE_FIELDS = ['name', 'description', 'target_date'] as const;

export const updateProjectSchema = defineToolSchema({
  name: 'projects.update',
  description:
    'Edit a project: rename it, change its description or target day, or change its status (pause, resume, ' +
    'finish, archive, reopen). Null keeps a field; an empty string clears the description or the day. ' +
    'Archiving asks the owner first. e.g. «أرشف مشروع الحملة القديمة»',
  input: z
    .strictObject({
      project_id: handleOf('project'),
      name: name.nullable().describe('The new name, or null to keep it'),
      description: z
        .string()
        .trim()
        .max(PROJECT_DESCRIPTION_MAX)
        .nullable()
        .describe('The new description, "" to clear it, or null to keep it'),
      target_date: z
        .union([day, z.literal('')])
        .nullable()
        .describe('The new target day as YYYY-MM-DD, "" to clear it, or null to keep it'),
      status: projectStatusSchema
        .nullable()
        .describe('active, paused, done or archived; null keeps it'),
    })
    .refine(
      (input) =>
        input.status !== null || PROJECT_UPDATE_FIELDS.some((field) => input[field] !== null),
      { message: 'change at least one field' },
    ),
  tier: 'write',
  // Archiving takes the project and its items out of every list (02 §5.3, F3.2 Behavior 2): the owner confirms it.
  risk: ({ status }): Risk => (status === 'archived' ? 'bulk' : 'write'),
  // The card names everything the call changes: an archive held as bulk must not carry a rename the owner never saw.
  describe: (input, { t }) => {
    const count = PROJECT_UPDATE_FIELDS.filter((field) => input[field] !== null).length;
    if (input.status === null) return t('tools.projects.update', { count });
    const status = t(`projects.status_${input.status}`);
    return count === 0
      ? t('tools.projects.set_status', { status })
      : t('tools.projects.update_and_set_status', { count, status });
  },
  scope: 'workspace',
  owner: 'F4.2',
  milestone: 'M2',
});

export const moveProjectSchema = defineToolSchema({
  name: 'projects.move',
  description:
    'Move a project, with all its items, to another business. Its group stays behind, and its items lose the tags ' +
    'of the old business. The owner confirms it first. e.g. «انقل مشروع التوريدات للمصنع»',
  input: z.strictObject({
    project_id: handleOf('project'),
    workspace_id: handleOf('workspace').describe('The business it goes to'),
  }),
  tier: 'bulk',
  describe: (_input, { t }) => t('tools.projects.move'),
  scope: 'tenant',
  owner: 'F4.2',
  milestone: 'M2',
});

export const PROJECT_TOOL_SCHEMAS = [
  listProjectsSchema,
  createProjectSchema,
  updateProjectSchema,
  moveProjectSchema,
] as const;
