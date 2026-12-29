// SPDX-License-Identifier: AGPL-3.0-only
import { foldWords, itemStatusSchema, itemTypeSchema } from '@dawwen/core';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** The longest search, in characters. */
export const SEARCH_QUERY_MAX = 200;
/** The most words of a search: each adds a condition to every stage. */
export const SEARCH_WORDS_MAX = 32;
export const SEARCH_LIMIT_DEFAULT = 20;
export const SEARCH_LIMIT_MAX = 50;

/** A comma list of the values of `values`, such as `task,follow_up`. */
const listOf = <E extends z.ZodEnum>(values: E, example: string) =>
  z
    .string()
    .transform((text, context): z.output<E>[] => {
      const parts = text.split(',');
      const parsed = z.array(values).safeParse(parts);
      if (parsed.success) return [...new Set(parsed.data)];
      context.addIssue({ code: 'custom', message: `One of ${values.options.join(', ')}` });
      return z.NEVER;
    })
    .meta({ description: `Comma list of: ${values.options.join(', ')}`, example });

export const searchQuerySchema = z
  .strictObject({
    q: z
      .string()
      .trim()
      .min(1)
      .max(SEARCH_QUERY_MAX)
      .refine((q) => foldWords(q).length <= SEARCH_WORDS_MAX, {
        message: `At most ${SEARCH_WORDS_MAX} words`,
      })
      .meta({
        description: `What to look for, in Arabic, English or Franco: at most ${SEARCH_QUERY_MAX} characters and ${SEARCH_WORDS_MAX} words`,
        example: 'فاتورة الكهربا',
      }),
    workspace_id: z.uuid().optional().meta({ description: 'Only items of this workspace' }),
    type: listOf(itemTypeSchema, 'task,follow_up').optional(),
    status: listOf(itemStatusSchema, 'inbox,todo').optional(),
    person_id: z.uuid().optional().meta({ description: 'Only items that name this person' }),
    tag_id: z.uuid().optional().meta({ description: 'Only items with this tag' }),
    from: z.iso
      .datetime({ offset: true })
      .optional()
      .meta({ description: 'Only items created at or after this moment' }),
    to: z.iso
      .datetime({ offset: true })
      .optional()
      .meta({ description: 'Only items created before this moment' }),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(SEARCH_LIMIT_MAX)
      .default(SEARCH_LIMIT_DEFAULT)
      .meta({ description: 'The most results, over all workspaces' }),
  })
  .meta({ id: 'SearchQuery' });

export class SearchQueryDto extends createZodDto(searchQuerySchema) {}

const rangeSchema = z
  .tuple([z.int().min(0), z.int().min(0)])
  .meta({ id: 'TextRange', description: '`[start, end)` in UTF-16 code units of its text' });

export const searchStageSchema = z.enum(['all', 'near', 'any']).meta({
  id: 'SearchStage',
  description:
    'How the result was found (SPIKE-08): `all` words by any key, then `near`ly all words of the title (trigrams), ' +
    'then `any` word',
});

const searchHitSchema = z
  .object({
    entity_type: z.literal('item'),
    id: z.uuid(),
    type: itemTypeSchema,
    status: itemStatusSchema.nullable(),
    title: z.string(),
    title_highlights: z.array(rangeSchema),
    snippet: z
      .string()
      .nullable()
      .meta({ description: 'The part of the body around its first hit; null for an empty body' }),
    snippet_highlights: z.array(rangeSchema),
    stage: searchStageSchema,
    created_at: z.iso.datetime({ offset: true }),
  })
  .meta({ id: 'SearchHit' });

export const searchResultSchema = z
  .object({
    groups: z
      .array(
        z.object({
          workspace_id: z.uuid(),
          hits: z.array(searchHitSchema),
        }),
      )
      .meta({ description: 'By workspace, in the order of their best hit; hits best first' }),
    complete: z.boolean().meta({
      description:
        'False when the time limit stopped the later stages: more items may match. The first stage always runs.',
    }),
  })
  .meta({ id: 'SearchResult' });

export class SearchResultDto extends createZodDto(searchResultSchema) {}

export type SearchQuery = z.output<typeof searchQuerySchema>;
export type SearchResult = z.infer<typeof searchResultSchema>;
export type SearchHit = z.infer<typeof searchHitSchema>;
export type SearchStage = z.infer<typeof searchStageSchema>;
