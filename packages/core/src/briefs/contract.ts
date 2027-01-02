// SPDX-License-Identifier: AGPL-3.0-only
// The contract of `brief.markPlayed` (T5.2-01): its runs for COMMAND_RUNS, and the cases of playing a brief on two
// devices. `commands/contract.ts` takes both, so that every Repo runs them: the memory one, SQLite on devices and
// Postgres. A brief belongs to a user, so the runs give theirs with `SESSION_USER`.
import type { AnyCommand, Session } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand, isSame } from '../commands/execute.js';
import { SESSION_USER } from '../commands/given.js';
import type { Json, Repo, Row } from '../commands/repo.js';
import { markBriefPlayed } from './commands.js';
import { BRIEF_LISTENED_MAX, briefPlayedFloor } from './row.js';

// The shapes of `commands/contract.ts` that this file needs, written out: that file imports this one.
interface ContractBench {
  session: Session;
  newId: () => string;
  transact: <T>(work: (repo: Repo) => Promise<T>) => Promise<T>;
}
interface ContractCase {
  name: string;
  run: (bench: ContractBench) => Promise<void>;
}
interface GivenRun {
  name: string;
  given: string;
  row: Row & { id: string };
}
type Run = GivenRun | { name: string; args: Json; after?: Row[] };

/** Fixed ids, because the runs are recorded for old clients. */
const BRIEF = (n: number) => `01900000-0000-7000-8000-00000000b1${n.toString(16).padStart(2, '0')}`;

/** A ready brief of the session's user, as the server synced it down. */
const givenBrief = (n: number, date: string): GivenRun => ({
  name: 'holds a ready brief',
  given: 'briefs',
  row: {
    id: BRIEF(n),
    user_id: SESSION_USER,
    date,
    locale: 'ar',
    script_hash: 'sha256:fixture',
    voice: 'fixture-voice',
    audio_object_key: `tts/${BRIEF(n)}.mp3`,
    duration_ms: 118_000,
    status: 'ready',
  },
});

/** For `brief.markPlayed`: what it must change, given the `now` of the runs. */
export const briefRuns = (moment: string): Readonly<Record<string, readonly Run[]>> => ({
  'brief.markPlayed': [
    // The day of the runs' moment (2026-12-19 in `commands/contract.ts`), so the moment is after its floor.
    givenBrief(1, '2026-12-19'),
    {
      name: 'marks it played, with what was heard',
      args: { id: BRIEF(1), listened_ms: 40_000 },
      after: [{ played_at: moment, listened_ms: 40_000 }],
    },
    {
      name: 'keeps the first moment and takes what was heard further',
      args: { id: BRIEF(1), listened_ms: 118_000 },
      after: [{ listened_ms: 118_000 }],
    },
    {
      name: 'changes nothing for an earlier position',
      args: { id: BRIEF(1), listened_ms: 40_000 },
      after: [],
    },
    { name: 'refuses no id', args: { listened_ms: 0 } },
    { name: 'refuses a negative position', args: { id: BRIEF(1), listened_ms: -1 } },
    { name: 'refuses a fraction', args: { id: BRIEF(1), listened_ms: 1.5 } },
    {
      name: 'refuses more than a device can have heard',
      args: { id: BRIEF(1), listened_ms: BRIEF_LISTENED_MAX + 1 },
    },
  ],
});

const moment = '2026-12-29T06:05:00.000Z';
const later = '2026-12-29T06:20:00.000Z';

function check(actual: unknown, expected: unknown, what: string) {
  if (isSame(actual as Json, expected as Json)) return;
  throw new Error(`${what}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
}

/** A ready brief of the bench's user, as the server synced it down. */
async function briefOf(bench: ContractBench, date: string): Promise<string> {
  const id = bench.newId();
  await bench.transact((repo) =>
    repo.insert('briefs', {
      id,
      user_id: bench.session.userId,
      date,
      locale: 'en',
      audio_object_key: `tts/${id}.mp3`,
      status: 'ready',
    }),
  );
  return id;
}

const run = (bench: ContractBench, command: AnyCommand, args: Json, at: string, issued?: string) =>
  bench.transact((repo) =>
    executeCommand(command, args, {
      repo,
      session: bench.session,
      now: new Date(at),
      issuedAt: issued === undefined ? undefined : new Date(issued),
    }),
  );

const stateOf = (bench: ContractBench, id: string) =>
  bench.transact(async (repo) => {
    const row: Row = (await repo.get('briefs', id)) ?? {};
    return { played_at: row['played_at'] ?? null, listened_ms: row['listened_ms'] ?? null };
  });

export const briefCases = (): ContractCase[] => [
  {
    name: '[F5.2] a brief heard on two devices keeps the earliest moment and the furthest position, in either order',
    run: async (bench) => {
      const id = await briefOf(bench, '2026-12-28');
      // The phone played it offline in the car first; its upload arrives after the laptop's, which heard less.
      await run(bench, markBriefPlayed, { id, listened_ms: 30_000 }, later);
      await run(bench, markBriefPlayed, { id, listened_ms: 110_000 }, later, moment);
      check(
        await stateOf(bench, id),
        { played_at: moment, listened_ms: 110_000 },
        'the earliest moment and the furthest position win',
      );
      check(
        (await run(bench, markBriefPlayed, { id: id.toUpperCase(), listened_ms: 110_000 }, later))
          .length,
        0,
        'changes the same position again',
      );
    },
  },
  {
    name: '[F5.2] a brief played offline is played when the owner played it, not when it synced',
    run: async (bench) => {
      const id = await briefOf(bench, '2026-12-27');
      await run(bench, markBriefPlayed, { id, listened_ms: 0 }, later, moment);
      check(await stateOf(bench, id), { played_at: moment, listened_ms: 0 }, 'the brief');
    },
  },
  {
    name: "[F5.2] a device whose clock was set back cannot put the play before the brief's day",
    run: async (bench) => {
      const id = await briefOf(bench, '2026-12-25');
      await run(
        bench,
        markBriefPlayed,
        { id, listened_ms: 5_000 },
        later,
        '1970-01-01T00:00:00.000Z',
      );
      check(
        await stateOf(bench, id),
        { played_at: briefPlayedFloor('2026-12-25'), listened_ms: 5_000 },
        'the brief',
      );
      // A real play later that day is not earlier than the floor, so the floor stays.
      await run(bench, markBriefPlayed, { id, listened_ms: 6_000 }, later, moment);
      check(
        await stateOf(bench, id),
        { played_at: '2026-12-24T00:00:00.000Z', listened_ms: 6_000 },
        'after',
      );
    },
  },
  {
    name: '[F5.2] a brief that the device does not hold is not found, and nothing changes',
    run: async (bench) => {
      const held = await briefOf(bench, '2026-12-26');
      const error = await run(
        bench,
        markBriefPlayed,
        { id: bench.newId(), listened_ms: 1_000 },
        moment,
      ).then(
        () => undefined,
        (reason: unknown) => reason,
      );
      check(error instanceof CommandError ? error.code : 'no CommandError', 'E_NOT_FOUND', 'error');
      check(await stateOf(bench, held), { played_at: null, listened_ms: 0 }, 'the held one');
    },
  },
];
