// SPDX-License-Identifier: AGPL-3.0-only
// Commands of the operator (`pnpm dawwen …`, or `node dist/cli.js …` in the api image). Runbook: docs/auth.md.
import { parseArgs } from 'node:util';
import { localeSchema } from '@dawwen/core';
import type { AuthDatabase } from '@dawwen/db';
import { schema } from '@dawwen/db';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { createAccount, INVITE_DAYS, isTimeZone, issueInvite, type Account } from './accounts.js';
import { OVERLAP_HOURS, PROBE_DAYS, ProbeCredentials, ProbeIssueError } from './probe.js';
import { type Hasher, newId } from './secrets.js';

export interface AdminContext {
  /** Connected as `dawwen_auth`, like sign-up: the command can do nothing that sign-in cannot. */
  db: AuthDatabase;
  /** Keyed with `AUTH_HASH_KEY`. Undefined when the environment has no key (development). */
  hasher: Hasher | undefined;
  clock: () => Date;
  print: (line: string) => void;
}

const USAGE = `Usage:
  dawwen admin:bootstrap --email <address> --locale <ar|en> --timezone <IANA zone>
      Creates the owner's tenant and user. Does nothing when the email already has an account.
  dawwen admin:invite --email <address> [--days <1-${INVITE_DAYS}>]
      Prints an invite for DAWWEN_SIGNUP_MODE=invite. Needs AUTH_HASH_KEY.
  dawwen admin:probe-credential --tenant <synthetic tenant id>
      Issues the probe credential of a synthetic tenant, or rotates it (the old one works ${OVERLAP_HOURS} more hours).
      Prints it once: store it only as a secret of the GitHub environment and in Coolify.`;

/** A mistake of the operator: printed with the usage, exit code 2. */
export class UsageError extends Error {
  override name = 'UsageError';
}

const emailSchema = z.string().trim().max(254).pipe(z.email());

/** Runs one command. Returns the exit code. */
export async function runAdmin(argv: readonly string[], context: AdminContext): Promise<number> {
  const [command = '', ...rest] = argv;
  try {
    switch (command) {
      case 'admin:bootstrap':
        await bootstrapCommand(rest, context);
        return 0;
      case 'admin:invite':
        inviteCommand(rest, context);
        return 0;
      case 'admin:probe-credential':
        await probeCommand(rest, context);
        return 0;
      default:
        throw new UsageError(command ? `Unknown command ${command}` : 'No command');
    }
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    context.print(`${error.message}\n\n${USAGE}`);
    return 2;
  }
}

function parse<const T extends Record<string, { type: 'string' }>>(
  args: readonly string[],
  options: T,
): Partial<Record<keyof T, string>> {
  try {
    const { values } = parseArgs({
      args: [...args],
      options,
      strict: true,
      allowPositionals: false,
    });
    return values;
  } catch (error) {
    // `--address-gender` lands here too: the owner answers that question in the app, never the operator (D-101).
    throw new UsageError((error as Error).message);
  }
}

function required<T>(name: string, value: string | undefined, schema: z.ZodType<T>): T {
  if (value === undefined) throw new UsageError(`--${name} is missing`);
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new UsageError(`--${name} is not valid`);
  return parsed.data;
}

async function bootstrapCommand(args: readonly string[], context: AdminContext): Promise<void> {
  const values = parse(args, {
    email: { type: 'string' },
    locale: { type: 'string' },
    timezone: { type: 'string' },
  });
  const email = required('email', values.email, emailSchema);
  const locale = required('locale', values.locale, localeSchema);
  const timezone = required('timezone', values.timezone, z.string().refine(isTimeZone));
  const { account, created } = await bootstrap(context.db, { email, locale, timezone });
  context.print(
    created
      ? `Created tenant ${account.tenantId} with owner ${account.userId}. Sign in with ${email}.`
      : `${email} already has an account (tenant ${account.tenantId}). Nothing changed.`,
  );
}

function inviteCommand(args: readonly string[], context: AdminContext): void {
  const values = parse(args, { email: { type: 'string' }, days: { type: 'string' } });
  const email = required('email', values.email, emailSchema);
  const days =
    values.days === undefined
      ? INVITE_DAYS
      : required(
          'days',
          values.days,
          z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(1).max(INVITE_DAYS)),
        );
  if (!context.hasher)
    throw new UsageError('AUTH_HASH_KEY is not set: the API could not check the invite');
  context.print(issueInvite(context.hasher, email, context.clock(), days));
}

async function probeCommand(args: readonly string[], context: AdminContext): Promise<void> {
  const values = parse(args, { tenant: { type: 'string' } });
  const tenantId = required('tenant', values.tenant, z.uuid());
  try {
    const { token, deviceId, rotated } = await new ProbeCredentials(
      context.db,
      context.clock,
    ).issue(tenantId);
    context.print(
      `${rotated ? 'Rotated' : 'Issued'} the probe credential of device ${deviceId}, valid ${PROBE_DAYS} days:\n${token}`,
    );
  } catch (error) {
    if (error instanceof ProbeIssueError) throw new UsageError(error.message);
    throw error;
  }
}

/**
 * The owner's tenant (F0.4 "Sign-up gate"). Safe to run again: an email that already has an account, in any tenant and
 * in any state, keeps it and nothing is written.
 */
export async function bootstrap(
  db: AuthDatabase,
  input: Parameters<typeof createAccount>[2],
): Promise<{ account: Account; created: boolean }> {
  const [existing] = await db.withLookup(input.email, (tx) =>
    tx
      .select({ tenantId: schema.users.tenant_id, userId: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.email, input.email)),
  );
  if (existing) return { account: existing, created: false };
  const tenantId = newId();
  const account = await db.withTenant({ tenantId }, (tx) => createAccount(tx, tenantId, input));
  return { account, created: true };
}
