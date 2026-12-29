// SPDX-License-Identifier: AGPL-3.0-only
// What the apps of a release upload, recorded when the release is tagged and replayed against every later server
// (02-architecture §3.4 rule 15, T0.7-23). Store-installed apps lag, so the server must still run what an older release
// queued offline. `pnpm command-fixtures record` writes a set; docs/commands.md says when.
import { z } from 'zod';
import { buildIdSchema } from './client-build.js';
import { COMMAND_RUNS, type CommandRun, isGiven } from './contract.js';
import type { AnyCommand } from './define.js';
import { OLD_UPLOADS, type OldUpload } from './old-uploads.js';
import { COMMANDS } from './registry.js';
import type { Json } from './repo.js';

/** Raised when the format changes in a way that the replay must handle. */
export const OLD_CLIENT_FORMAT = 1;

const jsonValue = z.unknown().refine((value) => value !== undefined, 'Required') as z.ZodType<Json>;

export const oldClientCommandSchema = z.strictObject({
  name: z.string().min(1),
  v: z.int().min(1),
  args: jsonValue,
  /** Where the example comes from: `COMMAND_RUNS: <run>` or `OLD_UPLOADS`. */
  source: z.string().min(1),
});

/**
 * A row that the devices of the release held before they uploaded, from a `given` run of COMMAND_RUNS. A column with
 * `SESSION_USER` is the user of the replaying device (`givenRow`).
 */
export const oldClientGivenSchema = z.strictObject({
  table: z.string().min(1),
  row: z.record(z.string(), jsonValue).and(z.object({ id: z.uuid() })),
  source: z.string().min(1),
});

export const oldClientSetSchema = z.strictObject({
  $comment: z.string(),
  format: z.literal(OLD_CLIENT_FORMAT),
  /** The tag of the release, or `baseline` for the set recorded before the first release. */
  release: z.string().regex(/^(baseline|v\d+\.\d+\.\d+|(mobile|desktop)-v\d+\.\d+\.\d+)$/),
  /** The commit it was recorded from. */
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  /** The build that sends the commands. The route checks the build, the replay only the commands. */
  build_id: buildIdSchema,
  /** Written through the Repo of the server before the first command. Sets recorded before T4.2-02 have none. */
  given: z.array(oldClientGivenSchema).optional(),
  /** In upload order: each command runs on what the ones before it left, as on a device. */
  commands: z.array(oldClientCommandSchema).min(1),
});

export type OldClientCommand = z.infer<typeof oldClientCommandSchema>;
export type OldClientGiven = z.infer<typeof oldClientGivenSchema>;
export type OldClientSet = z.infer<typeof oldClientSetSchema>;

const COMMENT =
  'Recorded by `pnpm command-fixtures record` (docs/commands.md). Replayed against the server by ' +
  'packages/sync/src/server/old-clients.integration.test.ts; every command must still be applied. Never edit by hand.';

/**
 * The commands that the apps of this commit can upload: for every `clientCallable` command, the runs of COMMAND_RUNS that
 * it accepts, then the older versions of OLD_UPLOADS that it still upgrades. Refused runs are left out: an app never
 * keeps a command that it could not run itself.
 */
export function recordOldClients(
  options: { release: string; commit: string; buildId: string },
  commands: readonly AnyCommand[] = COMMANDS,
  runs: typeof COMMAND_RUNS = COMMAND_RUNS,
  uploads: readonly OldUpload[] = OLD_UPLOADS,
): OldClientSet {
  const offline = commands.filter(({ clientCallable }) => clientCallable);
  const runsOf = (name: string) => (Object.hasOwn(runs, name) ? (runs[name] ?? []) : []);
  const given = offline.flatMap(({ name }): OldClientGiven[] =>
    runsOf(name)
      .filter(isGiven)
      .map(({ name: run, given: table, row }) => ({ table, row, source: `COMMAND_RUNS: ${run}` })),
  );
  const recorded = offline.flatMap(({ name, v }): OldClientCommand[] => {
    const versionOf = (other: string) => commands.find((known) => known.name === other)?.v ?? v;
    const accepted = runsOf(name)
      .filter((run): run is CommandRun => !isGiven(run) && run.after !== undefined)
      .map(({ name: run, command = name, args }) => ({
        name: command,
        v: versionOf(command),
        args,
        source: `COMMAND_RUNS: ${run}`,
      }));
    if (accepted.length === 0) throw new Error(`${name} has no accepted run in COMMAND_RUNS`);
    const older = uploads
      .filter((upload) => upload.name === name)
      .map(({ v: version, args }) => ({ name, v: version, args, source: 'OLD_UPLOADS' }));
    return [...accepted, ...older];
  });
  return oldClientSetSchema.parse({
    $comment: COMMENT,
    format: OLD_CLIENT_FORMAT,
    release: options.release,
    commit: options.commit,
    build_id: options.buildId,
    ...(given.length > 0 && { given }),
    commands: recorded,
  });
}
