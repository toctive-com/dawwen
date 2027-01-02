// SPDX-License-Identifier: AGPL-3.0-only
// The people tools of the agent, client half (E3 F3.2 Behavior 2 rows `people.*`, E4 F4.4, T4.4-09): search and read
// the directory, add a person (always a create-or-merge card, D-050), edit one, merge duplicates (bulk). Phone numbers,
// emails and WhatsApp ids are neither arguments nor results: they never reach a model (03-ai §7.4), the editor sets them.
import {
  PEOPLE_MERGE_MAX,
  PERSON_NAME_MAX,
  personRelationshipSchema,
  ROLE_TITLE_MAX,
} from '@dawwen/core';
import { z } from 'zod';
import { defineToolSchema } from './define.js';
import { handleOf } from './handle.js';

/** The most people one search returns. */
export const PEOPLE_SEARCH_LIMIT = 10;
/** The longest notes the agent writes on a person: a few lines the owner dictated, not a document. */
export const PERSON_NOTES_MAX = 2000;
/** Businesses the agent links a new person to at once. */
const NEW_PERSON_LINKS_MAX = 5;

const name = z.string().trim().min(1).max(PERSON_NAME_MAX);
const relationship = personRelationshipSchema.describe(
  'staff, client, supplier, partner, family or other',
);

export const searchPeopleSchema = defineToolSchema({
  name: 'people.search',
  description:
    'Find people of the directory by any name they go by: Arabic, Latin or Franco spelling, nickname or alias. ' +
    'Returns up to 10 people with their handles and businesses. e.g. «مين حسن بتاع المخزن؟»',
  input: z.strictObject({
    query: z.string().trim().min(1).max(PERSON_NAME_MAX).describe('A name as the owner said it'),
    workspace_id: handleOf('workspace')
      .nullable()
      .describe('Only people of this business (and personal contacts), or null for everyone'),
  }),
  tier: 'read',
  describe: ({ query }, { t }) => t('tools.people.search', { query }),
  scope: 'tenant',
  owner: 'F4.4',
  milestone: 'M2',
});

export const getPersonSchema = defineToolSchema({
  name: 'people.get',
  description:
    'Read one person: names, relationship, businesses and roles, notes, and how many open items wait on them, ' +
    'are owed to them or are assigned to them. e.g. «إيه اللي مستنيه من كريم؟»',
  input: z.strictObject({ person_id: handleOf('person') }),
  tier: 'read',
  describe: (_input, { t }) => t('tools.people.get'),
  scope: 'tenant',
  owner: 'F4.4',
  milestone: 'M2',
});

export const createPersonSchema = defineToolSchema({
  name: 'people.create',
  description:
    'Add a new person. Search first: the owner always confirms with one tap, choosing to add them or to merge ' +
    'them into one of the similar people shown. e.g. «ضيف كريم بتاع الألوميتال، مورد في المصنع»',
  input: z.strictObject({
    display_name: name.describe('The name as the owner said it'),
    name_alt: name.nullable().describe('Another spelling of the name, or null'),
    relationship,
    workspaces: z
      .array(
        z.strictObject({
          workspace_id: handleOf('workspace'),
          role_title: z
            .string()
            .trim()
            .min(1)
            .max(ROLE_TITLE_MAX)
            .nullable()
            .describe('Their role there, or null'),
        }),
      )
      .max(NEW_PERSON_LINKS_MAX)
      .describe('The businesses they work with; empty for a personal contact'),
    notes: z
      .string()
      .max(PERSON_NOTES_MAX)
      .nullable()
      .describe('Notes the owner dictated, or null'),
  }),
  tier: 'write',
  describe: ({ display_name }, { t }) => t('tools.people.create', { name: display_name }),
  scope: 'tenant',
  owner: 'F4.4',
  milestone: 'M2',
});

/** The fields of `people.update` the call changes: null keeps a field. */
export const PERSON_UPDATE_FIELDS = ['display_name', 'name_alt', 'relationship', 'notes'] as const;

export const updatePersonSchema = defineToolSchema({
  name: 'people.update',
  description:
    'Edit a person: name, other spelling, relationship or notes. Null keeps a field as it is; an empty string ' +
    'clears the other spelling or the notes. e.g. «غيّر اسم حسن لحسن علي»',
  input: z
    .strictObject({
      person_id: handleOf('person'),
      display_name: name.nullable().describe('The new name, or null to keep it'),
      name_alt: z
        .string()
        .trim()
        .max(PERSON_NAME_MAX)
        .nullable()
        .describe('The new other spelling, "" to clear it, or null to keep it'),
      relationship: relationship.nullable().describe('The new relationship, or null to keep it'),
      notes: z
        .string()
        .max(PERSON_NOTES_MAX)
        .nullable()
        .describe('The new notes, "" to clear them, or null to keep them'),
    })
    .refine((input) => PERSON_UPDATE_FIELDS.some((field) => input[field] !== null), {
      message: 'change at least one field',
    }),
  tier: 'write',
  describe: (input, { t }) =>
    t('tools.people.update', {
      count: PERSON_UPDATE_FIELDS.filter((field) => input[field] !== null).length,
    }),
  scope: 'tenant',
  owner: 'F4.4',
  milestone: 'M2',
});

export const mergePeopleSchema = defineToolSchema({
  name: 'people.merge',
  description:
    'Merge duplicate people into one: their items, businesses and names move to the person that stays, who ' +
    'keeps their own fields. The owner confirms it first. e.g. «حسن وأبو علي نفس الشخص»',
  input: z.strictObject({
    into_id: handleOf('person').describe('The person that stays'),
    person_ids: z
      .array(handleOf('person'))
      .min(1)
      .max(PEOPLE_MERGE_MAX)
      .describe('The duplicates that go into it'),
  }),
  tier: 'bulk',
  describe: ({ person_ids }, { t }) => t('tools.people.merge', { count: person_ids.length }),
  scope: 'tenant',
  owner: 'F4.4',
  milestone: 'M2',
});

export const PEOPLE_TOOL_SCHEMAS = [
  searchPeopleSchema,
  getPersonSchema,
  createPersonSchema,
  updatePersonSchema,
  mergePeopleSchema,
] as const;
