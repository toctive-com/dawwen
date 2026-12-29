// SPDX-License-Identifier: AGPL-3.0-only
// B2 fails for "48 hours" (D-111, 02-architecture §8.2, F0.6 AC 11), as three separate cases: unreachable, its key
// expired, the key's scope missing the bucket. Availability comes first: Postgres takes every write, the WAL queue
// grows to its bound and is dropped there instead of filling the disk; when B2 is back, a fresh full backup completes,
// a point-in-time restore after it succeeds, and one to a moment inside the gap is refused.
//
// 48 hours of WAL are compressed into a minute: the bound is eight segments (compose.chaos.yml), not 8 GB, and the
// scenario switches segments instead of waiting for them to fill.
import { ALERT_THRESHOLDS, Archive, fill, MISSING_WAL } from '../archive.ts';
import { BACKUP_BUCKET, garageOf } from '../objects.ts';
import { prepareMarks, tryWriteMark, writeMark } from '../probes.ts';
import type { Context, Scenario } from '../scenario.ts';
import type { Stack } from '../stack.ts';
import { type Clock, waitFor } from '../wait.ts';
import { expectRecovered } from './recovery.ts';

interface Failure {
  name: string;
  /** What B2 does wrong. */
  break(stack: Stack, clock: Clock): void | Promise<void>;
  mend(stack: Stack): void;
}

const garage = (stack: Stack, args: readonly string[]) => {
  const result = garageOf(stack)(args);
  if (result.status !== 0) throw new Error(`garage ${args.join(' ')}: ${result.stderr.trim()}`);
};

const { bucket, accessKeyId } = BACKUP_BUCKET;
const RIGHTS = ['--read', '--write', '--owner'];

export const FAILURES: readonly Failure[] = [
  {
    name: 'B2 unreachable',
    break: (stack) => stack.stop('b2'),
    mend: (stack) => stack.start('b2'),
  },
  {
    // Garage lets a key expire like a B2 application key; the owner then sets a new one (here: the old one again).
    name: 'the B2 key expired',
    break: async (stack, clock) => {
      garage(stack, ['key', 'set', '--expires-in', '1s', accessKeyId]);
      await clock.sleep(2000);
    },
    mend: (stack) => garage(stack, ['key', 'set', '--never-expires', accessKeyId]),
  },
  {
    name: 'the B2 key lost the bucket from its scope',
    break: (stack) => garage(stack, ['bucket', 'deny', ...RIGHTS, bucket, '--key', accessKeyId]),
    mend: (stack) => garage(stack, ['bucket', 'allow', ...RIGHTS, bucket, '--key', accessKeyId]),
  },
];

/** What Postgres logs when a child dies badly and it restarts every backend. */
export const SERVER_RESTART =
  /server process \(PID \d+\) (exited with exit code|was terminated by signal)|terminating any other active server processes|reinitializing/;

/** One segment ends this often: 48 hours of WAL in about half a minute. */
const SWITCH_MS = 1500;

/** Twice the bound in segments and some: the queue must reach it with the archive down. */
const segmentsToWrite = (archive: Archive) => Math.ceil((archive.max * 2) / archive.segment) + 4;

/**
 * How far past its bound the queue may grow: a push that waits for B2 holds Postgres' archiver for `archive-timeout`,
 * and the segments ended meanwhile wait behind it. At 8 GB and 60 s in production that is nothing; here it is a few.
 */
export const allowedOvershoot = (timeoutMs: number, switchMs: number, segment: number) =>
  (Math.ceil(timeoutMs / switchMs) + 1) * segment;

async function outage(
  context: Context,
  archive: Archive,
  failure: Failure,
  run: string,
): Promise<void> {
  const { stack, clock, check } = context;
  const name = failure.name;
  const archivedBefore = archive.archived();
  const since = new Date(clock.now()).toISOString();
  await failure.break(stack, clock);
  let writes = 0;
  let refusedWrites = 0;
  let highest = 0;
  let dropped = false;
  let inGap: string | undefined;
  const crossed = new Set<number>();
  for (let i = 0; i < segmentsToWrite(archive); i += 1) {
    if (tryWriteMark(stack, `gap ${name} ${run}`)) writes += 1;
    else refusedWrites += 1;
    archive.switchSegment();
    await clock.sleep(SWITCH_MS);
    const queue = archive.queue();
    highest = Math.max(highest, queue.bytes);
    for (const threshold of ALERT_THRESHOLDS) if (fill(queue) >= threshold) crossed.add(threshold);
    // Dropped segments count as archived although nothing reached B2.
    if (archive.archived() > archivedBefore) {
      dropped = true;
      inGap ??= archive.now();
    }
  }
  if (!dropped) {
    // The last push may still be waiting for B2.
    try {
      await waitFor(() => archive.archived() > archivedBefore, {
        what: 'the queue dropped',
        timeoutMs: archive.timeoutMs * 3 + 10_000,
        clock,
      });
      dropped = true;
      inGap = archive.now();
    } catch {
      // Reported below.
    }
  }
  check(
    `${name}: Postgres takes every write`,
    refusedWrites === 0,
    `${writes} writes, ${refusedWrites} refused`,
  );
  for (const threshold of ALERT_THRESHOLDS) {
    check(`${name}: the queue passes ${threshold * 100} % of its bound`, crossed.has(threshold));
  }
  check(`${name}: the queue is dropped at its bound`, dropped);
  const mb = (bytes: number) => `${Math.round(bytes / 1024 ** 2)} MB`;
  const overshoot = allowedOvershoot(archive.timeoutMs, SWITCH_MS, archive.segment);
  check(
    `${name}: the WAL queue stays bounded`,
    highest <= archive.max + overshoot,
    `highest ${mb(highest)}, bound ${mb(archive.max)} + ${mb(overshoot)} for one push timeout`,
  );
  const left = archive.queue();
  check(
    `${name}: after the drop the queue is under its bound`,
    left.bytes <= archive.max,
    mb(left.bytes),
  );
  await expectRecovered(context, `while ${name}`);
  // What the suite found once: a failed push made Postgres take a stray child for a crashed backend and restart.
  const restarts = stack
    .logs('postgres', since)
    .split('\n')
    .filter((line) => SERVER_RESTART.test(line));
  check(`${name}: Postgres never restarted`, restarts.length === 0, restarts[0]?.trim());

  failure.mend(stack);
  try {
    const { ms } = await waitFor(() => archive.check(), {
      what: 'archiving to B2 again',
      timeoutMs: 120_000,
      intervalMs: 3000,
      clock,
    });
    check(`${name}: archiving resumes when B2 is back`, true, `${Math.round(ms / 1000)} s`);
  } catch (error) {
    check(
      `${name}: archiving resumes when B2 is back`,
      false,
      error instanceof Error ? error.message : String(error),
    );
    return;
  }
  // The runbook's forced full backup (docs/ops/wal-archive-gap.md): the gap broke the chain of the last one.
  let backup: string;
  try {
    backup = archive.backup('full');
    check(`${name}: the fresh full backup completes`, true, backup);
  } catch (error) {
    check(
      `${name}: the fresh full backup completes`,
      false,
      error instanceof Error ? error.message : String(error),
    );
    return;
  }
  // pgBackRest keeps the end of a backup in whole seconds: a target in the same second could look older than it.
  await clock.sleep(1100);
  const after = `after ${name} ${run}`;
  writeMark(stack, after);
  const target = archive.now();
  // Recovery knows it reached a moment only from a commit after it.
  writeMark(stack, `past the target ${run}`);
  context.require(`${name}: the WAL after the backup is archived`, archive.check());
  const restored = await archive.pointInTime(target, after, { set: backup, clock });
  check(
    `${name}: a point-in-time restore after the new backup succeeds`,
    'count' in restored && restored.count === 1,
    'count' in restored ? `${restored.count} marks` : restored.refused,
  );
  if (inGap === undefined) return;
  const gap = await archive.pointInTime(inGap, `gap ${name} ${run}`, { clock });
  check(
    `${name}: a point-in-time restore to a moment inside the gap is refused`,
    'refused' in gap && MISSING_WAL.test(gap.refused),
    'refused' in gap ? gap.refused : `restored with ${gap.count} marks`,
  );
}

export const archiveOutage: Scenario = {
  name: 'archive-outage',
  title: 'B2 fails for 48 hours (unreachable, expired key, wrong bucket scope)',
  covers: ['F0.6-AC11', 'D-111', '02-architecture §8.2', 'T0.6-14'],
  async run(context) {
    const { stack } = context;
    prepareMarks(stack);
    const archive = new Archive(stack);
    archive.prepare();
    // The weekly full backup of T0.6-06, before anything fails.
    archive.backup('full');
    context.check('a full backup exists before the outage', true);
    // Marks of an earlier run on a kept stack (CHAOS_KEEP=1) do not count.
    const run = String(context.clock.now());
    for (const failure of FAILURES) await outage(context, archive, failure, run);
    context.gap(
      'the 25 % and 50 % alerts and WalArchivingPaused fire: their gauges come from the backup exporter of T0.6-06 and ' +
        'are evaluated by the telemetry stack (T0.8-04); this run checks the queue reaches both thresholds',
    );
    context.gap(
      'capture.create and the pipeline keep working: they come with F1.2 and F2.1; this run checks the API, the worker and PowerSync',
    );
    context.gap(
      'the archive-recovery check of T0.6-06 forces the full backup by itself; this run takes it as the runbook does',
    );
  },
};
