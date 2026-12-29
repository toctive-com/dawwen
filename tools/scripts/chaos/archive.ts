// SPDX-License-Identifier: AGPL-3.0-only
// pgBackRest inside the Postgres container of the chaos stack, against the stand-in of B2 (`b2` of
// compose.chaos.yml): the WAL archive queue, backups, and a point-in-time restore into a scratch directory of the
// container, started as a second server on its own socket (02-architecture §8.2).
import { MARKS_DB } from './probes.ts';
import { literal, type Stack } from './stack.ts';
import { type Clock, realClock, waitFor } from './wait.ts';

const STANZA = '--stanza=dawwen';

const UNITS: Record<string, number> = {
  '': 1,
  B: 1,
  KB: 1024,
  MB: 1024 ** 2,
  GB: 1024 ** 3,
  TB: 1024 ** 4,
};

/** A size as pgBackRest writes it (`8GB`, `128MB`; powers of 1024), in bytes. */
export function parseSize(text: string): number {
  const match = /^\s*(\d+)\s*([KMGT]?B?)\s*$/i.exec(text);
  const unit = UNITS[(match?.[2] ?? '').toUpperCase()];
  if (!match || unit === undefined) throw new Error(`Not a pgBackRest size: ${text}`);
  return Number(match[1]) * unit;
}

export interface Queue {
  /** WAL that Postgres has finished and not yet seen archived (`.ready` in pg_wal/archive_status). */
  bytes: number;
  /** What pgBackRest lets it grow to before it drops it (`archive-push-queue-max`). */
  max: number;
}

/** The share of the bound in use, as the alerts of infra/alerts/backups.rules.yaml compute it. */
export const fill = ({ bytes, max }: Queue) => (max > 0 ? bytes / max : 0);

/** The thresholds of ArchiveQueueFilling and ArchiveQueueCritical (02 §8.2). */
export const ALERT_THRESHOLDS = [0.25, 0.5] as const;

export type PointInTime = { count: number } | { refused: string };

/** Why Postgres or pgBackRest refuse a target the WAL does not reach; any other failure is not that refusal. */
export const MISSING_WAL =
  /recovery ended before configured recovery target was reached|could not (find|get|open) .*(WAL|write-ahead log)|unable to find .*(WAL|backup set)/i;

export class Archive {
  readonly max: number;
  /** How long a push waits for B2 before it fails (`archive-timeout`). */
  readonly timeoutMs: number;
  readonly segment: number;

  constructor(private readonly stack: Stack) {
    const env = (name: string) => stack.exec('postgres', ['printenv', name]).trim();
    this.max = parseSize(env('PGBACKREST_ARCHIVE_PUSH_QUEUE_MAX'));
    this.timeoutMs = Number(env('PGBACKREST_ARCHIVE_TIMEOUT')) * 1000;
    this.segment = Number(stack.value(`SELECT pg_size_bytes(current_setting('wal_segment_size'))`));
  }

  pgbackrest(args: readonly string[]): string {
    return this.stack.exec('postgres', ['pgbackrest', STANZA, ...args]);
  }

  /** Creates the stanza and checks that a WAL segment reaches the repository. */
  prepare(): void {
    this.pgbackrest(['stanza-create']);
    this.pgbackrest(['check']);
  }

  /** `pgbackrest check`: a fresh segment is archived and the repository is readable. */
  check(): boolean {
    return this.stack.tryExec('postgres', ['pgbackrest', STANZA, 'check']).status === 0;
  }

  /** Takes a backup and returns its label. */
  backup(type: 'full' | 'diff'): string {
    // A checkpoint at once, as the runbook takes it, instead of waiting for the next one.
    this.pgbackrest([`--type=${type}`, '--start-fast', 'backup']);
    const [info] = JSON.parse(this.pgbackrest(['--output=json', 'info'])) as {
      backup: { label: string }[];
    }[];
    const label = info?.backup.at(-1)?.label;
    if (label === undefined) throw new Error('pgbackrest info lists no backup');
    return label;
  }

  queue(): Queue {
    const ready = Number(
      this.stack.value(`SELECT count(*) FROM pg_ls_archive_statusdir() WHERE name LIKE '%.ready'`),
    );
    return { bytes: ready * this.segment, max: this.max };
  }

  /** Segments Postgres counts as archived; dropped ones count too. */
  archived(): number {
    return Number(this.stack.value('SELECT archived_count FROM pg_stat_archiver'));
  }

  /** Ends the current segment; with a write first, there is always something to end. */
  switchSegment(): void {
    this.stack.value('SELECT pg_switch_wal()');
  }

  now(): string {
    return this.stack.value(
      `SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') || '+00'`,
    );
  }

  /**
   * Restores a backup into a scratch directory, replays WAL up to `target` and starts it there. Returns the count of
   * marks with `tag` in the restored cluster, or the reason the restore was refused. Without `set`, pgBackRest picks the
   * newest backup that ended before the target, as a restore in the runbook does.
   */
  async pointInTime(
    target: string,
    tag: string,
    { set, clock = realClock }: { set?: string; clock?: Clock } = {},
  ): Promise<PointInTime> {
    const dir = `/tmp/pitr-${String(clock.now())}`;
    const socket = `${dir}-socket`;
    const log = `${dir}.log`;
    const sh = (script: string) => this.stack.tryExec('postgres', ['sh', '-c', script]);
    const fatal = () => lastLine(sh(`grep -E 'FATAL|PANIC' ${log} | tail -1`).stdout);
    try {
      const restore = this.stack.tryExec('postgres', [
        'pgbackrest',
        STANZA,
        `--pg1-path=${dir}`,
        ...(set ? [`--set=${set}`] : []),
        '--type=time',
        `--target=${target}`,
        '--target-action=promote',
        'restore',
      ]);
      if (restore.status !== 0) {
        return { refused: `pgbackrest restore: ${lastLine(restore.stderr || restore.stdout)}` };
      }
      sh(`mkdir -p ${socket}`);
      // A second server beside the first: its own socket, no port, no archiving, no hot standby checks.
      const options = [
        '-c config_file=/etc/postgresql/dawwen/small.conf',
        `-c data_directory=${dir}`,
        "-c listen_addresses=''",
        `-c unix_socket_directories=${socket}`,
        '-c archive_mode=off',
        '-c hot_standby=off',
        '-c shared_buffers=32MB',
      ].join(' ');
      const start = sh(`pg_ctl --pgdata=${dir} --log=${log} --options="${options}" start`);
      if (start.status !== 0) return { refused: fatal() || lastLine(start.stdout) };
      const query =
        `psql --no-psqlrc --tuples-only --no-align --host=${socket} --dbname=${MARKS_DB} ` +
        `--command="SELECT count(*) FROM marks WHERE tag = ${literal(tag).replaceAll('"', '\\"')}"`;
      // Without hot standby, connections wait for the end of recovery; a recovery that fails stops the server.
      const { value } = await waitFor(
        (): PointInTime | undefined => {
          const count = sh(query);
          if (count.status === 0) return { count: Number(count.stdout.trim()) };
          if (sh(`pg_ctl --pgdata=${dir} status`).status !== 0)
            return { refused: fatal() || 'the server stopped' };
          return undefined;
        },
        { what: 'the restored server', timeoutMs: 180_000, intervalMs: 1000, clock },
      );
      return value;
    } finally {
      sh(
        `pg_ctl --pgdata=${dir} --mode=immediate stop >/dev/null 2>&1; rm -rf ${dir} ${socket} ${log}`,
      );
    }
  }
}

function lastLine(text: string): string {
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .at(-1) ?? ''
  );
}
