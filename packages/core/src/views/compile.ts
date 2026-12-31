// SPDX-License-Identifier: AGPL-3.0-only
// The one compiler of `ViewQuery` (E4 F4.5 Behavior 1): the same query gives the same ordered ids on a device (PowerSync's
// SQLite) and on the server (Postgres), which the parity test of `@dawwen/sync` checks over random queries (F4.5-AC1).
//
// Rules that keep the two databases equal:
// - Every value is a parameter; the text holds only the column names of `VIEW_COLUMNS`.
// - Every row is the tenant's and live (`deleted_at IS NULL`), also in sub-queries, whatever the scope.
// - NULLs sort last in both directions (`(x IS NULL)` first): SQLite puts them first and Postgres last.
// - Text sorts by bytes (`COLLATE "C"` on Postgres, `BINARY` on SQLite); moments sort as the text a device stores
//   (UTC with milliseconds, 02 §3.4.2), so Postgres truncates to milliseconds before it compares.
// - Enums sort by their order in `core`, never by the database's idea of them.
// - Ties end with the item id, so the order is total.
import type { z } from 'zod';
import { itemStatusSchema } from '../enums.js';
import { CLOSED_ITEM_STATUSES } from '../items/status-machine.js';
import type { DEVICE_ROWS, DeviceTable } from '../sync/rows.js';
import type { ResolveContext } from '../time/context.js';
import { userDay, weekStartOf } from '../time/relative.js';
import { addDays, fromLocal, isoDate, isZone, type LocalDate, parseIsoDate } from '../time/zone.js';
import {
  DUE_BUCKETS,
  type DueBucket,
  type ViewDateRange,
  type ViewFilters,
  type ViewGroupBy,
  type ViewQuery,
  type ViewQueryInput,
  viewQuerySchema,
  type ViewSort,
} from './query.js';
import {
  join,
  param,
  raw,
  sql,
  type SqlCast,
  type SqlDialect,
  type SqlFragment,
  type SqlParam,
  toPositional,
} from './sql.js';

/**
 * Every column a view reads, per table. The SQL names no other, and the tests check that each one exists in the
 * Postgres schema of `@dawwen/db` and in the PowerSync tables of `@dawwen/sync`.
 */
export const VIEW_COLUMNS = {
  items: [
    'id',
    'tenant_id',
    'workspace_id',
    'project_id',
    'goal_id',
    'parent_item_id',
    'type',
    'title',
    'body',
    'status',
    'priority',
    'due_at',
    'due_date',
    'scheduled_for',
    'energy',
    'filing_state',
    'provenance',
    'sort_key',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  workspaces: ['id', 'tenant_id', 'sort_key'],
  projects: ['id', 'tenant_id', 'group_id', 'sort_key', 'deleted_at'],
  item_tags: ['tenant_id', 'item_id', 'tag_id', 'deleted_at'],
  item_people: ['tenant_id', 'item_id', 'person_id', 'role', 'deleted_at'],
  item_postponements: ['tenant_id', 'item_id', 'in_window'],
} as const satisfies {
  [Table in DeviceTable]?: readonly (keyof z.output<(typeof DEVICE_ROWS)[Table]> & string)[];
};
type ViewTable = keyof typeof VIEW_COLUMNS;

/** What a query is relative to: the tenant, and the user's day and week (D-036, D-037). */
export interface ViewContext {
  tenantId: string;
  now: Date;
  /** IANA zone of the user. */
  zone: string;
  /** The user-day, `YYYY-MM-DD`: before Fajr it is still yesterday under `day_rollover='fajr'`. */
  today: string;
  /** 0 is Sunday; `time_prefs.week_start`, Saturday (6) by default. */
  weekStart: number;
  /**
   * The first moment of the user-day `date` (`YYYY-MM-DD`): its Fajr under `day_rollover='fajr'` (D-037), the same
   * boundary as `userDay`. Missing: midnight in `zone`. The due filters and buckets cut exact times here, so a task due
   * at 04:30 before Fajr belongs to the day that is still running.
   */
  dayStart?: (date: string) => Date;
}

/** The context of a view from the time context of the user (F2.4), with the user-day boundary of `userDay`. */
export function viewContextOf(tenantId: string, ctx: ResolveContext): ViewContext {
  const fajr = ctx.time_prefs.day_rollover === 'fajr';
  return {
    tenantId,
    now: ctx.now,
    zone: ctx.zone,
    today: isoDate(userDay(ctx).date),
    weekStart: ctx.time_prefs.week_start,
    ...(fajr && { dayStart: (date: string) => ctx.prayer_times(parseIsoDate(date)!).fajr }),
  };
}

/** A compiled view. Run it with `toPositional`, or as fragments where a driver builds its own placeholders. */
export interface CompiledView extends SqlFragment {
  readonly dialect: SqlDialect;
}

/** A row of a view: the item, and the key of its group (`null` when the query has no grouping or the item no group). */
export interface ViewRow {
  id: string;
  group_key: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function checkContext(context: ViewContext): { today: LocalDate } {
  if (!UUID.test(context.tenantId)) throw new TypeError('The tenant of a view is not a UUID');
  if (Number.isNaN(context.now.getTime())) throw new RangeError('Invalid now');
  if (!isZone(context.zone)) throw new RangeError(`Unknown time zone: ${context.zone}`);
  if (!Number.isInteger(context.weekStart) || context.weekStart < 0 || context.weekStart > 6) {
    throw new RangeError('A week starts on a day 0–6');
  }
  const today = parseIsoDate(context.today);
  if (!today) throw new RangeError('Today is not a date');
  return { today };
}

/** Builds the SQL of one dialect. Holds no state but the context. */
class Compiler {
  constructor(
    private readonly dialect: SqlDialect,
    private readonly context: ViewContext,
    private readonly today: LocalDate,
  ) {}

  private readonly pg = () => this.dialect === 'postgres';

  /** `alias.column`, for a column of `VIEW_COLUMNS` only. */
  col<Table extends ViewTable>(
    alias: string,
    _table: Table,
    column: (typeof VIEW_COLUMNS)[Table][number],
  ): SqlFragment {
    return raw(`${alias}.${column}`);
  }

  item(column: (typeof VIEW_COLUMNS)['items'][number]): SqlFragment {
    return this.col('items', 'items', column);
  }

  p(value: SqlParam, cast?: SqlCast): SqlFragment {
    return param(this.dialect, value, cast);
  }

  in(column: SqlFragment, values: readonly SqlParam[], cast?: SqlCast): SqlFragment {
    return sql`${column} IN (${join(
      values.map((value) => this.p(value, cast)),
      ', ',
    )})`;
  }

  /** `TRUE` as each database writes a stored boolean. */
  get true(): SqlFragment {
    return raw(this.pg() ? 'TRUE' : '1');
  }

  /** Text of a uuid, an integer or an enum: none depends on a session setting of Postgres. */
  text(expression: SqlFragment): SqlFragment {
    return this.pg() ? sql`(${expression})::text` : sql`CAST(${expression} AS TEXT)`;
  }

  /** `YYYY-MM-DD` of a date column, whatever the session's `DateStyle`. */
  dateText(column: SqlFragment): SqlFragment {
    return this.pg() ? sql`to_char(${column}, 'YYYY-MM-DD')` : column;
  }

  /** Byte order for text. */
  bytes(expression: SqlFragment): SqlFragment {
    return this.pg() ? sql`(${expression} COLLATE "C")` : expression;
  }

  /** A moment as a device stores it: UTC with milliseconds. */
  instantText(column: SqlFragment): SqlFragment {
    return this.pg()
      ? sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`
      : column;
  }

  /** A moment to the millisecond that devices keep. */
  millis(column: SqlFragment): SqlFragment {
    return this.pg() ? sql`date_trunc('milliseconds', ${column})` : column;
  }

  date(date: LocalDate): SqlFragment {
    return this.p(isoDate(date), 'date');
  }

  /** The first moment of the user-day `date`: the context's boundary, else midnight in the user's zone. */
  startOf(date: LocalDate): SqlFragment {
    const instant = this.context.dayStart
      ? this.context.dayStart(isoDate(date))
      : fromLocal({ ...date, hour: 0, minute: 0 }, this.context.zone).instant;
    if (!(instant instanceof Date) || Number.isNaN(instant.getTime())) {
      throw new RangeError(`No start for the day ${isoDate(date)}`);
    }
    return this.p(instant.toISOString(), 'timestamptz');
  }

  // --- Filters -------------------------------------------------------------------------------------------------------

  /** Due on a day of `[from, to]`: by its date, or by its moment in the user's zone. */
  dueIn(from: LocalDate | undefined, to: LocalDate | undefined): SqlFragment {
    const byDate: SqlFragment[] = [];
    const byMoment: SqlFragment[] = [];
    if (from) {
      byDate.push(sql`${this.item('due_date')} >= ${this.date(from)}`);
      byMoment.push(sql`${this.item('due_at')} >= ${this.startOf(from)}`);
    }
    if (to) {
      byDate.push(sql`${this.item('due_date')} <= ${this.date(to)}`);
      byMoment.push(sql`${this.item('due_at')} < ${this.startOf(addDays(to, 1))}`);
    }
    return sql`((${join(byDate, ' AND ')}) OR (${join(byMoment, ' AND ')}))`;
  }

  /** Due before today, or at a moment that has passed. */
  get past(): SqlFragment {
    return sql`(${this.item('due_date')} < ${this.date(this.today)} OR ${this.item('due_at')} < ${this.p(
      this.context.now.toISOString(),
      'timestamptz',
    )})`;
  }

  get noDue(): SqlFragment {
    return sql`(${this.item('due_at')} IS NULL AND ${this.item('due_date')} IS NULL)`;
  }

  get weekEnd(): LocalDate {
    return addDays(weekStartOf(this.today, this.context.weekStart), 6);
  }

  due(filter: NonNullable<ViewFilters['due']>): SqlFragment {
    if (!('preset' in filter)) return this.range(filter, (from, to) => this.dueIn(from, to));
    switch (filter.preset) {
      case 'overdue':
        return sql`((${this.item('status')} IS NULL OR ${this.item('status')} NOT IN (${join(
          CLOSED_ITEM_STATUSES.map((status) => this.p(status)),
          ', ',
        )})) AND ${this.past})`;
      case 'today':
        return this.dueIn(this.today, this.today);
      case 'this_week':
        return this.dueIn(weekStartOf(this.today, this.context.weekStart), this.weekEnd);
      case 'no_date':
        return this.noDue;
    }
  }

  range(
    range: ViewDateRange,
    build: (from: LocalDate | undefined, to: LocalDate | undefined) => SqlFragment,
  ): SqlFragment {
    const day = (text: string | undefined) =>
      text === undefined ? undefined : parseIsoDate(text)!;
    return build(day(range.from), day(range.to));
  }

  scheduled(range: ViewDateRange | null): SqlFragment {
    if (range === null) return sql`${this.item('scheduled_for')} IS NULL`;
    return this.range(range, (from, to) =>
      join(
        [
          ...(from ? [sql`${this.item('scheduled_for')} >= ${this.date(from)}`] : []),
          ...(to ? [sql`${this.item('scheduled_for')} <= ${this.date(to)}`] : []),
        ],
        ' AND ',
      ),
    );
  }

  /**
   * Joins that the filters, groups and sorts need, by alias, each added once. Sub-rows are read through joins and
   * uncorrelated sub-queries, never per item: PowerSync's tables are views without indexes, where a correlated
   * sub-query would scan the whole table for every item.
   */
  private readonly joins = new Map<string, SqlFragment>();

  private addJoin(alias: string, build: () => SqlFragment): void {
    if (!this.joins.has(alias)) this.joins.set(alias, build());
  }

  get tenant(): SqlFragment {
    return this.p(this.context.tenantId, 'uuid');
  }

  /** The item's postponements, as many as the device has: the rows inside the sync window (02 §2.13). */
  get postponedCount(): SqlFragment {
    // TODO(T5.3-01): add `pp.deleted_at IS NULL` here once #195 puts tombstones on `item_postponements`, so an undone
    // postponement stops counting (F4.5 Behavior 2 "Undo"), and add `deleted_at` to `VIEW_COLUMNS.item_postponements`.
    const pp = (column: (typeof VIEW_COLUMNS)['item_postponements'][number]) =>
      this.col('pp', 'item_postponements', column);
    this.addJoin(
      'pc',
      () =>
        sql`LEFT JOIN (SELECT ${pp('item_id')} AS item_id, count(*) AS n FROM item_postponements pp WHERE ${pp(
          'tenant_id',
        )} = ${this.tenant} AND ${pp('in_window')} = ${this.true} GROUP BY ${pp('item_id')}) pc ON pc.item_id = ${this.item('id')}`,
    );
    return raw('coalesce(pc.n, 0)');
  }

  /** The live links to people of the tenant's items, in `role` and to `people` when given. */
  peopleLinks(people: readonly string[] | undefined, role: string | undefined): SqlFragment {
    const ip = (column: (typeof VIEW_COLUMNS)['item_people'][number]) =>
      this.col('ip', 'item_people', column);
    return join(
      [
        sql`${ip('tenant_id')} = ${this.tenant}`,
        sql`${ip('deleted_at')} IS NULL`,
        ...(people ? [this.in(ip('person_id'), people, 'uuid')] : []),
        ...(role ? [sql`${ip('role')} = ${this.p(role)}`] : []),
      ],
      ' AND ',
    );
  }

  contains(column: SqlFragment, text: string): SqlFragment {
    return this.pg()
      ? sql`strpos(${column}, ${this.p(text, 'text')}) > 0`
      : sql`instr(${column}, ${this.p(text)}) > 0`;
  }

  where(query: ViewQuery): SqlFragment {
    const { filters: f, scope } = query;
    const conditions: SqlFragment[] = [
      sql`${this.item('tenant_id')} = ${this.tenant}`,
      sql`${this.item('deleted_at')} IS NULL`,
    ];
    if (scope.kind === 'workspace') {
      conditions.push(sql`${this.item('workspace_id')} = ${this.p(scope.id, 'uuid')}`);
    } else if (scope.kind === 'workspaces') {
      conditions.push(this.in(this.item('workspace_id'), scope.ids, 'uuid'));
    }
    if (f.type) conditions.push(this.in(this.item('type'), f.type));
    if (f.status) conditions.push(this.in(this.item('status'), f.status));
    if (f.priority) conditions.push(this.in(this.item('priority'), f.priority, 'int'));
    if (f.energy) conditions.push(this.in(this.item('energy'), f.energy));
    if (f.filing_state) conditions.push(this.in(this.item('filing_state'), f.filing_state));
    if (f.provenance) conditions.push(this.in(this.item('provenance'), f.provenance));
    if (f.project_id) conditions.push(this.in(this.item('project_id'), f.project_id, 'uuid'));
    if (f.goal_id) conditions.push(this.in(this.item('goal_id'), f.goal_id, 'uuid'));
    if (f.group_id) {
      const p = (column: (typeof VIEW_COLUMNS)['projects'][number]) =>
        this.col('p', 'projects', column);
      conditions.push(
        sql`${this.item('project_id')} IN (SELECT ${p('id')} FROM projects p WHERE ${p('tenant_id')} = ${
          this.tenant
        } AND ${p('deleted_at')} IS NULL AND ${this.in(p('group_id'), f.group_id, 'uuid')})`,
      );
    }
    if (f.tag_id) {
      const it = (column: (typeof VIEW_COLUMNS)['item_tags'][number]) =>
        this.col('it', 'item_tags', column);
      conditions.push(
        sql`${this.item('id')} IN (SELECT ${it('item_id')} FROM item_tags it WHERE ${it('tenant_id')} = ${
          this.tenant
        } AND ${it('deleted_at')} IS NULL AND ${this.in(it('tag_id'), f.tag_id, 'uuid')})`,
      );
    }
    if (f.person_id || f.person_role) {
      conditions.push(
        sql`${this.item('id')} IN (SELECT ip.item_id FROM item_people ip WHERE ${this.peopleLinks(
          f.person_id,
          f.person_role,
        )})`,
      );
    }
    if (f.due) conditions.push(this.due(f.due));
    if (f.scheduled_for !== undefined) conditions.push(this.scheduled(f.scheduled_for));
    if (f.postponed_min !== undefined) {
      conditions.push(sql`${this.postponedCount} >= ${this.p(f.postponed_min, 'int')}`);
    }
    if (f.has_subtasks !== undefined) {
      const c = (column: (typeof VIEW_COLUMNS)['items'][number]) => this.col('c', 'items', column);
      // `parent_item_id IS NOT NULL`, so `NOT IN` never meets a NULL.
      const parents = sql`(SELECT ${c('parent_item_id')} FROM items c WHERE ${c('tenant_id')} = ${
        this.tenant
      } AND ${c('deleted_at')} IS NULL AND ${c('parent_item_id')} IS NOT NULL)`;
      conditions.push(sql`${this.item('id')} ${raw(f.has_subtasks ? 'IN' : 'NOT IN')} ${parents}`);
    }
    if (f.q !== undefined) {
      conditions.push(
        sql`(${this.contains(this.item('title'), f.q)} OR ${this.contains(this.item('body'), f.q)})`,
      );
    }
    return join(conditions, ' AND ');
  }

  // --- Order ---------------------------------------------------------------------------------------------------------

  /** NULLs last in both directions. */
  nullsLast(expression: SqlFragment, dir: 'asc' | 'desc' = 'asc'): SqlFragment[] {
    return [
      sql`(${expression} IS NULL)`,
      sql`${expression} ${raw(dir === 'asc' ? 'ASC' : 'DESC')}`,
    ];
  }

  /** The rank of an enum value in `values`, from code. */
  rank(column: SqlFragment, values: readonly string[]): SqlFragment {
    return sql`CASE ${column} ${join(
      values.map((value, index) => sql`WHEN ${this.p(value)} THEN ${raw(String(index))}`),
      ' ',
    )} END`;
  }

  /**
   * The bucket of the list (F4.5 Behavior 2), first match wins: its name, or its index in `DUE_BUCKETS` for the order.
   * What is past is overdue in the bucket, whatever its status; the `overdue` filter also asks for an open item.
   */
  dueBucket(as: 'name' | 'rank'): SqlFragment {
    const tomorrow = addDays(this.today, 1);
    const value = (bucket: DueBucket) =>
      as === 'name' ? this.p(bucket, 'text') : raw(String(DUE_BUCKETS.indexOf(bucket)));
    const cases: [DueBucket, SqlFragment][] = [
      ['no_date', this.noDue],
      ['overdue', this.past],
      ['today', this.dueIn(this.today, this.today)],
      ['tomorrow', this.dueIn(tomorrow, tomorrow)],
      ['this_week', this.dueIn(this.today, this.weekEnd)],
    ];
    return sql`CASE ${join(
      cases.map(([bucket, when]) => sql`WHEN ${when} THEN ${value(bucket)}`),
      ' ',
    )} ELSE ${value('later')} END`;
  }

  /** The sort key of the item's workspace or project, by bytes. */
  sortKeyOf(table: 'workspaces' | 'projects', id: SqlFragment): SqlFragment {
    const alias = table === 'workspaces' ? 'w' : 'pj';
    const o = (column: 'id' | 'tenant_id' | 'sort_key') => this.col(alias, table, column);
    this.addJoin(
      alias,
      () =>
        sql`LEFT JOIN ${raw(table)} ${raw(alias)} ON ${o('tenant_id')} = ${this.tenant} AND ${o('id')} = ${id}`,
    );
    return this.bytes(o('sort_key'));
  }

  group(by: ViewGroupBy, filters: ViewFilters): { key: SqlFragment; order: SqlFragment[] } {
    switch (by) {
      case 'none':
        return { key: raw('NULL'), order: [] };
      case 'due_bucket':
        return { key: this.dueBucket('name'), order: [this.dueBucket('rank')] };
      case 'project':
        return {
          key: this.text(this.item('project_id')),
          order: [
            // Items without a project last; the projects by their own order, not by id.
            sql`(${this.item('project_id')} IS NULL)`,
            ...this.nullsLast(this.sortKeyOf('projects', this.item('project_id'))),
            this.item('project_id'),
          ],
        };
      case 'workspace':
        return {
          key: this.text(this.item('workspace_id')),
          order: [
            ...this.nullsLast(this.sortKeyOf('workspaces', this.item('workspace_id'))),
            this.item('workspace_id'),
          ],
        };
      case 'priority':
        return {
          key: this.text(this.item('priority')),
          order: this.nullsLast(this.item('priority')),
        };
      case 'status':
        return {
          key: this.text(this.item('status')),
          order: this.nullsLast(this.rank(this.item('status'), itemStatusSchema.options)),
        };
      case 'person': {
        // The first person on the item by id, among those the filter names: an item is in one group only.
        const ip = (column: (typeof VIEW_COLUMNS)['item_people'][number]) =>
          this.col('ip', 'item_people', column);
        this.addJoin(
          'pf',
          () =>
            sql`LEFT JOIN (SELECT ${ip('item_id')} AS item_id, min(${this.bytes(
              this.text(ip('person_id')),
            )}) AS person_id FROM item_people ip WHERE ${this.peopleLinks(
              filters.person_id,
              filters.person_role,
            )} GROUP BY ${ip('item_id')}) pf ON pf.item_id = ${this.item('id')}`,
        );
        const first = this.bytes(raw('pf.person_id'));
        return { key: raw('pf.person_id'), order: this.nullsLast(first) };
      }
    }
  }

  sort({ field, dir }: ViewSort): SqlFragment[] {
    const direction = raw(dir === 'asc' ? 'ASC' : 'DESC');
    switch (field) {
      case 'priority':
        return this.nullsLast(this.item('priority'), dir);
      case 'due':
        // Known limit: an exact time sorts by its UTC text and a date-only item by its date, so in a zone behind UTC an
        // evening task can sort after a date-only item of the next day. SQLite has no zone data to find the local day
        // of a moment; within a day, and between days apart, the order is right on both databases alike.
        return this.nullsLast(
          this.bytes(
            sql`coalesce(${this.instantText(this.item('due_at'))}, ${this.dateText(this.item('due_date'))})`,
          ),
          dir,
        );
      case 'created':
        return [sql`${this.millis(this.item('created_at'))} ${direction}`];
      case 'updated':
        return [sql`${this.millis(this.item('updated_at'))} ${direction}`];
      case 'manual':
        return [sql`${this.bytes(this.item('sort_key'))} ${direction}`];
      case 'postponed':
        return [sql`${this.postponedCount} ${direction}`];
    }
  }

  compile(query: ViewQuery): SqlFragment {
    // Filters, groups and sorts first: they add the joins.
    const where = this.where(query);
    const group = this.group(query.group_by, query.filters);
    const order = [
      ...group.order,
      ...query.sort.flatMap((key) => this.sort(key)),
      sql`${this.item('id')} ASC`,
    ];
    const joins = this.joins.size > 0 ? sql` ${join([...this.joins.values()], ' ')}` : raw('');
    return sql`SELECT ${this.item('id')} AS id, ${group.key} AS group_key FROM items${joins} WHERE ${where} ORDER BY ${join(
      order,
      ', ',
    )} LIMIT ${this.p(query.limit, 'int')}`;
  }
}

/**
 * Compiles a query, after checking it with `viewQuerySchema` (a saved view or the agent may send anything). Throws a
 * `ZodError` for a query outside the grammar.
 */
export function compileViewQuery(
  input: ViewQueryInput,
  context: ViewContext,
  dialect: SqlDialect,
): CompiledView {
  const query = viewQuerySchema.parse(input);
  const { today } = checkContext(context);
  return { dialect, ...new Compiler(dialect, context, today).compile(query) };
}

/** A compiled view as text with `?` (SQLite) or `$n` (Postgres) placeholders, and its parameters. */
export function viewSql(compiled: CompiledView): { sql: string; params: SqlParam[] } {
  return toPositional(compiled, compiled.dialect);
}
