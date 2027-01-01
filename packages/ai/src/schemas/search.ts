// SPDX-License-Identifier: AGPL-3.0-only
// The answer of `search.rewrite` (03-ai §1.2, F3.5 Behavior 4, prompt v1): up to three search queries and the filters of
// the question. People and workspaces are handles (§5.3 rule 1); a time phrase is a `WhenSpecWire` that code resolves
// through F2.4 (`resolveEgyptianExpression`), so the model never writes a date. Optional values are lists of at most
// one, not `nullable()`, so the schema adds no union (§5.4.4).
import { whenSpecWireSchema } from '@dawwen/core';
import { z } from 'zod';
import { WORKSPACE_HANDLE } from './route.js';

export const PERSON_HANDLE = /^P\d{1,3}$/;

/** F3.5 Behavior 4: at most three queries. */
export const SEARCH_MAX_QUERIES = 3;
export const SEARCH_MAX_QUERY_CHARS = 200;
export const SEARCH_MAX_PEOPLE = 5;
export const SEARCH_MAX_WORKSPACES = 5;

/**
 * Which way the question looks in time, a fact of its grammar: «قلت إيه / عملت إيه» is `past`, «ورايا إيه / هعمل إيه» is
 * `upcoming`. Code uses it only to pick the past or the coming occurrence of a phrase that has both («الخميس», «رمضان»).
 */
export const SEARCH_DIRECTIONS = ['past', 'upcoming', 'any'] as const;
export type SearchDirection = (typeof SEARCH_DIRECTIONS)[number];

export const searchRewriteSchema = z.object({
  /** The phrasings to search, without the time phrase; the question's own words first. */
  queries: z.array(z.string().min(1).max(SEARCH_MAX_QUERY_CHARS)).min(1).max(SEARCH_MAX_QUERIES),
  /** `P<n>` handles of the people the question is about. */
  people: z.array(z.string().regex(PERSON_HANDLE)).max(SEARCH_MAX_PEOPLE),
  /** `W<n>` handles of the workspaces the question names. */
  workspaces: z.array(z.string().regex(WORKSPACE_HANDLE)).max(SEARCH_MAX_WORKSPACES),
  /** The one time phrase of the question, as lexical facts; `[]` when there is none. */
  when: z.array(whenSpecWireSchema).max(1),
  direction: z.enum(SEARCH_DIRECTIONS),
});

export type SearchRewrite = z.infer<typeof searchRewriteSchema>;
