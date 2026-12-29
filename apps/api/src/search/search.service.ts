// SPDX-License-Identifier: AGPL-3.0-only
// Keyword search on the server (F3.5 Behavior 3, T3.5-01): `items.search_norm` and the trigrams of `items.title_norm`, in
// the stages of SPIKE-08. First the items with all words, by any key; then those whose title has all words nearly;
// then those with any word. The later stages run only to fill the page, within a time limit.
import { type DeviceSession, queryKeys, type WordKeys } from '@dawwen/core';
import { type Database, searchQuery, type Transaction } from '@dawwen/db';
import { type SQL, sql } from 'drizzle-orm';
import { highlights, snippet } from './highlight.js';
import type { SearchHit, SearchQuery, SearchResult, SearchStage } from './search.dto.js';

export interface SearchOptions {
  /**
   * Milliseconds from the start of a search after which no later stage starts, and a running one is cancelled
   * (`statement_timeout`). The first stage always runs. Default `SEARCH_BUDGET_MS`.
   */
  budgetMs?: number | undefined;
  /** A clock in milliseconds for the budget. Default `performance.now`. */
  now?: (() => number) | undefined;
}

/**
 * The search p95 target of F3.5 is 300 ms; the later stages stop in time to keep it (SPIKE-08 "Speed"), with 100 ms
 * left for the first stage, the highlights and the answer.
 */
export const SEARCH_BUDGET_MS = 200;

/** ts_rank weights `{D, C, B, A}`: a folded word counts most, a sound key least. */
const WEIGHTS = '{0.05, 0.3, 0.6, 1.0}';

/** `query_canceled`: the statement ran out of its `statement_timeout`. */
const QUERY_CANCELED = '57014';

interface Row extends Record<string, unknown> {
  id: string;
  workspace_id: string;
  type: SearchHit['type'];
  status: SearchHit['status'];
  title: string;
  body: string;
  created_at: string | Date;
}

const isCanceled = (error: unknown): boolean => {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if ((cause as { code?: unknown }).code === QUERY_CANCELED) return true;
  }
  return false;
};

/**
 * Runs `work` in a savepoint that Postgres cancels after `ms`. Undefined when it was cancelled; the transaction goes on
 * as before the savepoint.
 */
export async function withinBudget<T>(
  tx: Transaction,
  ms: number,
  work: (tx: Transaction) => Promise<T>,
): Promise<T | undefined> {
  try {
    return await tx.transaction(async (savepoint) => {
      // SET takes no parameter; the value is a whole number of milliseconds, at least 1 (0 would mean no limit).
      await savepoint.execute(
        sql.raw(`SET LOCAL statement_timeout = ${Math.max(1, Math.ceil(ms))}`),
      );
      const result = await work(savepoint);
      await savepoint.execute(sql`SET LOCAL statement_timeout = DEFAULT`);
      return result;
    });
  } catch (error) {
    if (isCanceled(error)) return undefined;
    throw error;
  }
}

/** The conditions of the filters (F3.5 Behavior 3), on `items i`. */
function filtersOf(query: SearchQuery): SQL[] {
  const filters: SQL[] = [sql`i.deleted_at IS NULL`];
  if (query.workspace_id) filters.push(sql`i.workspace_id = ${query.workspace_id}`);
  if (query.type)
    filters.push(
      sql`i.type::text IN (${sql.join(
        query.type.map((type) => sql`${type}`),
        sql`, `,
      )})`,
    );
  if (query.status)
    filters.push(
      sql`i.status::text IN (${sql.join(
        query.status.map((status) => sql`${status}`),
        sql`, `,
      )})`,
    );
  if (query.person_id) {
    filters.push(sql`EXISTS (
      SELECT 1 FROM item_people l
      WHERE l.tenant_id = i.tenant_id AND l.item_id = i.id AND l.person_id = ${query.person_id}
        AND l.deleted_at IS NULL)`);
  }
  if (query.tag_id) {
    filters.push(sql`EXISTS (
      SELECT 1 FROM item_tags l
      WHERE l.tenant_id = i.tenant_id AND l.item_id = i.id AND l.tag_id = ${query.tag_id}
        AND l.deleted_at IS NULL)`);
  }
  if (query.from) filters.push(sql`i.created_at >= ${query.from}::timestamptz`);
  if (query.to) filters.push(sql`i.created_at < ${query.to}::timestamptz`);
  return filters;
}

/** The query of one stage: what matches and its rank, best first. */
function stageQuery(
  stage: SearchStage,
  words: readonly WordKeys[],
  filters: readonly SQL[],
  seen: readonly string[],
  limit: number,
): SQL {
  const any = searchQuery(words, '|');
  const [match, rank] = ((): [SQL, SQL] => {
    switch (stage) {
      case 'all':
        return [
          sql`i.search_norm @@ ${searchQuery(words, '&')}::tsquery`,
          sql`ts_rank(${WEIGHTS}::float4[], i.search_norm, ${any}::tsquery)`,
        ];
      case 'near':
        // Every word nearly in the title (`<%`, the threshold of `pg_trgm`). Under row-level security Postgres cannot
        // use the GIN indexes for `@@` and `<%`, which are not leakproof, so every item of the tenant is read. With
        // several words, the cheap `@@` of any word comes first and spares most rows the trigrams (7 times faster, the
        // same results on the searches of SPIKE-08); a search whose every word is misspelled beyond its keys is then
        // not found. With one word it would find only what the first stage found, so the trigrams run alone.
        return [
          sql.join(
            [
              ...(words.length > 1 ? [sql`i.search_norm @@ ${any}::tsquery`] : []),
              ...words.map(({ word }) => sql`${word} <% i.title_norm`),
            ],
            sql` AND `,
          ),
          sql`(${sql.join(
            words.map(({ word }) => sql`word_similarity(${word}, i.title_norm)`),
            sql` + `,
          )})`,
        ];
      case 'any':
        return [
          sql`i.search_norm @@ ${any}::tsquery`,
          sql`ts_rank(${WEIGHTS}::float4[], i.search_norm, ${any}::tsquery)`,
        ];
    }
  })();
  const conditions = [match, ...filters];
  if (seen.length > 0)
    conditions.push(
      sql`i.id NOT IN (${sql.join(
        seen.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
  return sql`
    SELECT i.id, i.workspace_id, i.type, i.status, i.title, i.body, i.created_at
    FROM items i
    WHERE ${sql.join(conditions, sql` AND `)}
    ORDER BY ${rank} DESC, i.updated_at DESC, i.id
    LIMIT ${limit}`;
}

const STAGES: readonly SearchStage[] = ['all', 'near', 'any'];

export class SearchService {
  private readonly budgetMs: number;
  private readonly now: () => number;

  constructor(
    private readonly db: Database,
    { budgetMs = SEARCH_BUDGET_MS, now = () => performance.now() }: SearchOptions = {},
  ) {
    this.budgetMs = budgetMs;
    this.now = now;
  }

  /** The items of the tenant that `query` finds, grouped by workspace (F3.5 Behavior 3). */
  async search({ tenantId, userId }: DeviceSession, query: SearchQuery): Promise<SearchResult> {
    const words = queryKeys(query.q);
    // Only words that SPIKE-08 leaves out, or none at all: nothing to look for.
    if (searchQuery(words, '|') === '') return { groups: [], complete: true };
    const deadline = this.now() + this.budgetMs;
    const filters = filtersOf(query);
    const found: { row: Row; stage: SearchStage }[] = [];
    let complete = true;
    await this.db.withTenant({ tenantId, userId }, async (tx) => {
      for (const stage of STAGES) {
        const wanted = query.limit - found.length;
        if (wanted === 0) break;
        // With one word, any word is all words.
        if (stage === 'any' && words.length === 1) break;
        const statement = stageQuery(
          stage,
          words,
          filters,
          found.map(({ row }) => row.id),
          wanted,
        );
        const run = async (on: Transaction) => (await on.execute<Row>(statement)).rows;
        let rows: Row[] | undefined;
        if (stage === 'all') rows = await run(tx);
        else {
          const left = deadline - this.now();
          rows = left > 0 ? await withinBudget(tx, left, run) : undefined;
        }
        if (!rows) {
          complete = false;
          break;
        }
        found.push(...rows.map((row) => ({ row, stage })));
      }
    });
    return { groups: groupOf(found.map(({ row, stage }) => hitOf(row, stage, words))), complete };
  }
}

function hitOf(
  row: Row,
  stage: SearchStage,
  words: readonly WordKeys[],
): SearchHit & {
  workspace_id: string;
} {
  const part = snippet(row.body, words);
  return {
    workspace_id: row.workspace_id,
    entity_type: 'item',
    id: row.id,
    type: row.type,
    status: row.status,
    title: row.title,
    title_highlights: highlights(row.title, words),
    snippet: part?.text ?? null,
    snippet_highlights: part?.highlights ?? [],
    stage,
    created_at: new Date(row.created_at).toISOString(),
  };
}

/** Hits by workspace, the workspaces in the order of their best hit. */
function groupOf(hits: readonly (SearchHit & { workspace_id: string })[]): SearchResult['groups'] {
  const groups = new Map<string, SearchHit[]>();
  for (const { workspace_id, ...hit } of hits) {
    const group = groups.get(workspace_id);
    if (group) group.push(hit);
    else groups.set(workspace_id, [hit]);
  }
  return [...groups].map(([workspace_id, group]) => ({ workspace_id, hits: group }));
}
