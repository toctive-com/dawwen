// SPDX-License-Identifier: AGPL-3.0-only
// The output of the `ViewQuery` compiler (T4.5-01): parameters only, tenant and soft-delete always, both dialects. That
// both give the same rows is the parity test of `@dawwen/sync` (view-parity.integration.test.ts).
import { describe, expect, test } from 'vitest';
import { resolveContext, type PrayerTimes } from '../time/context.js';
import { fromLocal, type LocalDate, parseIsoDate } from '../time/zone.js';
import {
  compileViewQuery,
  VIEW_COLUMNS,
  type ViewContext,
  viewContextOf,
  viewSql,
} from './compile.js';
import { viewGroupBySchema, type ViewQueryInput, viewSortFieldSchema } from './query.js';
import { join, param, sql, toPositional } from './sql.js';

const TENANT = '01900000-0000-7000-8000-000000000001';
const WS = '01900000-0000-7000-8000-000000000010';
const CONTEXT: ViewContext = {
  tenantId: TENANT,
  now: new Date('2026-12-29T10:30:00.000Z'),
  zone: 'Africa/Cairo',
  today: '2026-12-29',
  weekStart: 6,
};

const both = (query: ViewQueryInput, context = CONTEXT) =>
  (['sqlite', 'postgres'] as const).map((dialect) => ({
    dialect,
    ...viewSql(compileViewQuery(query, context, dialect)),
  }));

/** Words that may appear in the SQL text: keywords, functions, aliases and the columns of `VIEW_COLUMNS`. */
const ALLOWED = new Set([
  ...Object.values(VIEW_COLUMNS).flat(),
  ...Object.keys(VIEW_COLUMNS),
  ...'select as from where and or not in is null order by asc desc limit case when then else end left join on group count coalesce instr strpos cast text uuid date timestamptz int collate c to_char at time zone utc yyyy mm dd t hh24 mi ss ms z date_trunc milliseconds min true exists n item_id group_key person_id pc pf pj w p it ip pp c o'.split(
    ' ',
  ),
]);

/** Everything the SQL text says, without its placeholders, numbers and punctuation. */
const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z_0-9]+/)
    .filter((word) => word !== '' && !/^\d+$/.test(word));

const ALL: ViewQueryInput = {
  scope: { kind: 'workspaces', ids: [WS] },
  filters: {
    type: ['task'],
    status: ['todo', 'waiting'],
    priority: [1],
    project_id: [WS],
    group_id: [WS],
    tag_id: [WS],
    person_id: [WS],
    person_role: 'assignee',
    goal_id: [WS],
    due: { from: '2026-12-01', to: '2026-12-31' },
    scheduled_for: { from: '2026-12-01' },
    energy: ['high'],
    filing_state: ['manual'],
    provenance: ['user'],
    postponed_min: 3,
    has_subtasks: false,
    q: "'; DROP TABLE items; --",
  },
  sort: viewSortFieldSchema.options.slice(0, 4).map((field) => ({ field, dir: 'desc' as const })),
  group_by: 'person',
  limit: 25,
};

describe('[T4.5-01] ViewQuery compiler', () => {
  test('[security] the text holds no value of the query: every value is a parameter', () => {
    for (const { dialect, sql: text, params } of both(ALL)) {
      expect(text).not.toContain('DROP');
      expect(text).not.toContain(WS);
      expect(text).not.toContain(TENANT);
      expect(params).toContain("'; DROP TABLE items; --");
      expect(params).toContain(TENANT);
      const placeholders = dialect === 'sqlite' ? text.match(/\?/g) : text.match(/\$\d+/g);
      expect(placeholders).toHaveLength(params.length);
      for (const word of wordsOf(text)) expect(ALLOWED, `${dialect}: ${word}`).toContain(word);
    }
  });

  test('[security] every query is the tenant’s and live, with its limit, in every combination', () => {
    const queries: ViewQueryInput[] = [
      {},
      ALL,
      ...viewGroupBySchema.options.map((group_by) => ({ group_by })),
      ...viewSortFieldSchema.options.map((field) => ({ sort: [{ field }] })),
    ];
    for (const query of queries) {
      for (const { sql: text, params } of both(query)) {
        expect(text).toMatch(
          /WHERE items\.tenant_id = (\?|\$\d+::uuid) AND items\.deleted_at IS NULL/,
        );
        expect(text).toMatch(/ LIMIT (\?|\$\d+::int)$/);
        expect(params.at(-1)).toBe(viewQueryLimit(query));
        expect(params).toContain(TENANT);
      }
    }
  });

  test('sub-rows are tenant-scoped and live too, and read once (no correlated sub-query)', () => {
    const [sqlite] = both(ALL);
    const text = sqlite!.sql;
    expect(text).toContain('it.tenant_id = ? AND it.deleted_at IS NULL');
    expect(text).toContain('ip.tenant_id = ? AND ip.deleted_at IS NULL');
    expect(text).toContain('p.tenant_id = ? AND p.deleted_at IS NULL');
    expect(text).toContain('pp.tenant_id = ? AND pp.in_window = 1');
    // Joins and IN lists reference no column of the outer `items` inside their sub-query.
    for (const sub of text.match(/\(SELECT [^()]*(\([^()]*\)[^()]*)*\)/g) ?? []) {
      expect(sub).not.toMatch(/items\./);
    }
    expect(text.match(/\.tenant_id = \?/g)!.length).toBeGreaterThanOrEqual(6);
  });

  test('postgres types every parameter that is not compared with an enum', () => {
    const [, postgres] = both({ filters: { due: { preset: 'today' }, q: 'x' }, limit: 5 });
    expect(postgres!.sql).toContain('items.due_date >= $2::date');
    expect(postgres!.sql).toContain('items.due_at >= $4::timestamptz');
    expect(postgres!.sql).toContain('strpos(items.title, $6::text) > 0');
    expect(postgres!.params.slice(1, 5)).toEqual([
      '2026-12-29',
      '2026-12-29',
      // Cairo is UTC+2 in winter: its day starts at 22:00 UTC the day before.
      '2026-12-28T22:00:00.000Z',
      '2026-12-29T22:00:00.000Z',
    ]);
  });

  test('NULLs last and byte order on both; moments to the millisecond on postgres', () => {
    const [sqlite, postgres] = both({
      sort: [
        { field: 'due', dir: 'desc' },
        { field: 'created', dir: 'asc' },
      ],
    });
    expect(sqlite!.sql).toContain(
      'ORDER BY (coalesce(items.due_at, items.due_date) IS NULL), coalesce(items.due_at, items.due_date) DESC, items.created_at ASC, items.id ASC',
    );
    expect(postgres!.sql).toContain(
      `to_char(items.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
    );
    expect(postgres!.sql).toContain(`COLLATE "C") DESC`);
    // Not `due_date::text`, which follows the session's DateStyle.
    expect(postgres!.sql).toContain(`to_char(items.due_date, 'YYYY-MM-DD')`);
    expect(postgres!.sql).not.toContain('(items.due_date)::text');
    expect(postgres!.sql).toContain(
      `date_trunc('milliseconds', items.created_at) ASC, items.id ASC`,
    );
  });

  test('scopes: the portfolio adds nothing, a workspace one condition, workspaces a list', () => {
    const [portfolio] = both({});
    expect(portfolio!.sql).not.toContain('workspace_id');
    const [one] = both({ scope: { kind: 'workspace', id: WS } });
    expect(one!.sql).toContain('items.workspace_id = ?');
    expect(one!.params[1]).toBe(WS);
    const [list] = both({ scope: { kind: 'workspaces', ids: [WS, TENANT] } });
    expect(list!.sql).toContain('items.workspace_id IN (?, ?)');
  });

  test('due presets: overdue is open and past; this week runs from the week start for 7 days', () => {
    const [overdue] = both({ filters: { due: { preset: 'overdue' } } });
    expect(overdue!.sql).toContain('(items.status IS NULL OR items.status NOT IN (?, ?))');
    expect(overdue!.params).toEqual([
      TENANT,
      'done',
      'cancelled',
      '2026-12-29',
      CONTEXT.now.toISOString(),
      500,
    ]);
    const [week] = both({ filters: { due: { preset: 'this_week' } } });
    // Tuesday 29 December: the Saturday week is 26 December to 1 January.
    expect(week!.params.slice(1, 5)).toEqual([
      '2026-12-26',
      '2027-01-01',
      '2026-12-25T22:00:00.000Z',
      '2027-01-01T22:00:00.000Z',
    ]);
    const [none] = both({ filters: { due: { preset: 'no_date' } } });
    expect(none!.sql).toContain('(items.due_at IS NULL AND items.due_date IS NULL)');
    const [from] = both({ filters: { due: { from: '2026-12-30' } } });
    expect(from!.sql).toContain('((items.due_date >= ?) OR (items.due_at >= ?))');
    const [to] = both({ filters: { due: { to: '2026-12-30' } } });
    expect(to!.sql).toContain('((items.due_date <= ?) OR (items.due_at < ?))');
    expect(to!.params).toContain('2026-12-30T22:00:00.000Z');
  });

  test('scheduled: a range, an open end, or no day', () => {
    const [range] = both({ filters: { scheduled_for: { from: '2026-12-01', to: '2026-12-02' } } });
    expect(range!.sql).toContain('items.scheduled_for >= ? AND items.scheduled_for <= ?');
    const [to] = both({ filters: { scheduled_for: { to: '2026-12-02' } } });
    expect(to!.sql).toContain('items.scheduled_for <= ?');
    expect(to!.sql).not.toContain('items.scheduled_for >=');
    const [none] = both({ filters: { scheduled_for: null } });
    expect(none!.sql).toContain('items.scheduled_for IS NULL');
  });

  test('sub-items, people and postponements', () => {
    const [withSubs] = both({ filters: { has_subtasks: true } });
    expect(withSubs!.sql).toContain('items.id IN (SELECT c.parent_item_id FROM items c');
    const [withoutSubs] = both({ filters: { has_subtasks: false } });
    expect(withoutSubs!.sql).toContain('items.id NOT IN (SELECT c.parent_item_id');
    expect(withoutSubs!.sql).toContain('c.parent_item_id IS NOT NULL');
    const [role] = both({ filters: { person_role: 'waiting_on' } });
    expect(role!.sql).toContain('ip.role = ?');
    expect(role!.sql).not.toContain('ip.person_id IN');
    const [postponed, pg] = both({
      filters: { postponed_min: 2 },
      sort: [{ field: 'postponed', dir: 'desc' }],
    });
    // One join for the filter and the sort.
    expect(postponed!.sql.match(/LEFT JOIN/g)).toHaveLength(1);
    expect(postponed!.sql).toContain('coalesce(pc.n, 0) >= ?');
    expect(pg!.sql).toContain('pp.in_window = TRUE');
    // An undone postponement keeps a tombstoned row that does not count.
    expect(postponed!.sql).toContain('pp.deleted_at IS NULL');
    expect(pg!.sql).toContain('pp.deleted_at IS NULL');
  });

  test('groups: a key and an order for each', () => {
    const keys = Object.fromEntries(
      viewGroupBySchema.options.map((group_by) => [group_by, both({ group_by })[0]!.sql]),
    );
    expect(keys.none).toContain('NULL AS group_key');
    expect(keys.due_bucket).toMatch(/CASE WHEN .* THEN \? .* ELSE \? END AS group_key/);
    expect(keys.project).toContain(
      'LEFT JOIN projects pj ON pj.tenant_id = ? AND pj.id = items.project_id',
    );
    expect(keys.workspace).toContain(
      'LEFT JOIN workspaces w ON w.tenant_id = ? AND w.id = items.workspace_id',
    );
    expect(keys.priority).toContain('CAST(items.priority AS TEXT) AS group_key');
    expect(keys.status).toContain('CASE items.status WHEN ? THEN 0');
    expect(keys.person).toContain('pf.person_id AS group_key');
    const [bucket] = both({ group_by: 'due_bucket' });
    for (const name of ['no_date', 'overdue', 'today', 'tomorrow', 'this_week', 'later']) {
      expect(bucket!.params).toContain(name);
    }
  });

  test('a query outside the grammar throws before any SQL is written', () => {
    expect(() => compileViewQuery({ limit: 0 }, CONTEXT, 'sqlite')).toThrow();
    expect(() =>
      compileViewQuery(
        { sort: [{ field: 'title' }] } as unknown as ViewQueryInput,
        CONTEXT,
        'sqlite',
      ),
    ).toThrow();
  });

  test('[security] a context that is not checked is refused', () => {
    const bad: [Partial<ViewContext>, RegExp][] = [
      [{ tenantId: "x' OR '1'='1" }, /tenant/],
      [{ now: new Date('nope') }, /now/],
      [{ zone: 'Mars/Olympus' }, /zone/],
      [{ weekStart: 7 }, /week/],
      [{ weekStart: 1.5 }, /week/],
      [{ today: '2026-13-01' }, /date/],
    ];
    for (const [change, message] of bad) {
      expect(() => compileViewQuery({}, { ...CONTEXT, ...change }, 'postgres')).toThrow(message);
    }
  });

  test('the context of a view follows the user-day: before Fajr, today is yesterday (D-037)', () => {
    const fajr = (date: LocalDate): PrayerTimes => {
      const at = fromLocal({ ...date, hour: 4, minute: 50 }, 'Africa/Cairo').instant;
      return { fajr: at, sunrise: at, dhuhr: at, asr: at, maghrib: at, isha: at };
    };
    const unused = () => {
      throw new Error('unused');
    };
    const ctx = (now: string, time_prefs?: unknown) =>
      resolveContext({
        now: new Date(now),
        prayer_times: fajr,
        hijri: { toHijri: unused, fromHijri: unused },
        calendar: { days: unused },
        time_prefs,
      });
    // 01:30 Cairo on Wednesday 30 December.
    const night = viewContextOf(TENANT, ctx('2026-12-29T23:30:00.000Z'));
    expect(night).toMatchObject({
      tenantId: TENANT,
      now: new Date('2026-12-29T23:30:00.000Z'),
      zone: 'Africa/Cairo',
      today: '2026-12-29',
      weekStart: 6,
    });
    // The user-day starts at Fajr, the boundary of `userDay`.
    expect(night.dayStart?.('2026-12-30')).toEqual(new Date('2026-12-30T02:50:00.000Z'));
    const midnight = viewContextOf(
      TENANT,
      ctx('2026-12-29T23:30:00.000Z', { day_rollover: 'midnight', week_start: 0 }),
    );
    expect(midnight).toMatchObject({ today: '2026-12-30', weekStart: 0 });
    expect(midnight.dayStart).toBeUndefined();
  });

  test('[D-037] a moment before Fajr belongs to the running user-day: 04:30 at 03:30 is today', () => {
    // 03:30 Cairo on Wednesday 30 December, before Fajr (04:50): the user-day is still Tuesday 29.
    const night: ViewContext = {
      ...CONTEXT,
      now: new Date('2026-12-30T01:30:00.000Z'),
      today: '2026-12-29',
      dayStart: (date) =>
        fromLocal({ ...parse(date), hour: 4, minute: 50 }, 'Africa/Cairo').instant,
    };
    const [today] = both({ filters: { due: { preset: 'today' } } }, night);
    // Tuesday runs from its Fajr to Wednesday's Fajr: 04:30 on Wednesday (02:30 UTC) is inside.
    expect(today!.params.slice(3, 5)).toEqual([
      '2026-12-29T02:50:00.000Z',
      '2026-12-30T02:50:00.000Z',
    ]);
    expect('2026-12-30T02:30:00.000Z' < '2026-12-30T02:50:00.000Z').toBe(true);
    const [bucket] = both({ group_by: 'due_bucket' }, night);
    expect(bucket!.params).toContain('2026-12-30T02:50:00.000Z');
    expect(bucket!.params).not.toContain('2026-12-29T22:00:00.000Z');
  });

  test('[D-037] on a Cairo DST night the day boundaries follow the clock change', () => {
    // Summer time starts at 00:00 on Friday 24 April 2026: the clock jumps to 01:00 (UTC+3).
    const spring: ViewContext = {
      ...CONTEXT,
      today: '2026-04-24',
      now: new Date('2026-04-24T09:00:00.000Z'),
    };
    const [midnight] = both({ filters: { due: { preset: 'today' } } }, spring);
    // Friday starts at 01:00 (+03) = 22:00 UTC on Thursday; Saturday at 00:00 (+03) = 21:00 UTC.
    expect(midnight!.params.slice(3, 5)).toEqual([
      '2026-04-23T22:00:00.000Z',
      '2026-04-24T21:00:00.000Z',
    ]);
    const fajr: ViewContext = {
      ...spring,
      dayStart: (date) =>
        fromLocal({ ...parse(date), hour: 4, minute: 50 }, 'Africa/Cairo').instant,
    };
    const [atFajr] = both({ filters: { due: { preset: 'today' } } }, fajr);
    expect(atFajr!.params.slice(3, 5)).toEqual([
      '2026-04-24T01:50:00.000Z',
      '2026-04-25T01:50:00.000Z',
    ]);
    // Winter time returns at 24:00 on Thursday 29 October: Friday 30 starts at 00:00 (+02).
    const autumn: ViewContext = {
      ...CONTEXT,
      today: '2026-10-29',
      now: new Date('2026-10-29T09:00:00.000Z'),
    };
    const [fallBack] = both({ filters: { due: { preset: 'today' } } }, autumn);
    expect(fallBack!.params.slice(3, 5)).toEqual([
      '2026-10-28T21:00:00.000Z',
      '2026-10-29T22:00:00.000Z',
    ]);
  });

  test('a day boundary that is no moment is refused', () => {
    const broken: ViewContext = { ...CONTEXT, dayStart: () => new Date('nope') };
    expect(() =>
      compileViewQuery({ filters: { due: { preset: 'today' } } }, broken, 'sqlite'),
    ).toThrow(/No start/);
  });

  test('groups by project follow the projects’ own order, not their ids', () => {
    const [sqlite, postgres] = both({ group_by: 'project' });
    expect(sqlite!.sql).toContain(
      'ORDER BY (items.project_id IS NULL), (pj.sort_key IS NULL), pj.sort_key ASC, items.project_id, ',
    );
    expect(postgres!.sql).toContain(
      'ORDER BY (items.project_id IS NULL), ((pj.sort_key COLLATE "C") IS NULL)',
    );
  });
});

const parse = (date: string): LocalDate => parseIsoDate(date)!;

describe('[T4.5-01] SQL fragments', () => {
  test('placeholders follow the dialect, and casts only on postgres', () => {
    const fragment = sql`a = ${param('postgres', 'x', 'uuid')} AND b IN (${join(
      [param('postgres', 1), param('postgres', 2, 'int')],
      ', ',
    )})`;
    expect(toPositional(fragment, 'postgres')).toEqual({
      sql: 'a = $1::uuid AND b IN ($2, $3::int)',
      params: ['x', 1, 2],
    });
    expect(toPositional(sql`a = ${param('sqlite', 'x', 'uuid')}`, 'sqlite')).toEqual({
      sql: 'a = ?',
      params: ['x'],
    });
    expect(toPositional(join([], ', '), 'sqlite')).toEqual({ sql: '', params: [] });
  });
});

function viewQueryLimit(query: ViewQueryInput): number {
  return query.limit ?? 500;
}
