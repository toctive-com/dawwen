// SPDX-License-Identifier: AGPL-3.0-only
// Reads infra/alerts/security.yaml: the thresholds of the security alert class (06-quality §8.3).
import { readFile } from 'node:fs/promises';
import { securityEventKindSchema } from '@dawwen/core';
import { parse } from 'yaml';
import { z } from 'zod';

export type SecurityEventKind = z.infer<typeof securityEventKindSchema>;

const UNITS = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

/** `15m`, `1h`, `7d` in milliseconds. */
export function parseDuration(text: string): number {
  const match = /^([1-9]\d*)([smhd])$/.exec(text);
  if (!match) throw new TypeError(`Not a duration such as 15m, 1h or 7d: ${text}`);
  return Number(match[1]) * UNITS[match[2] as keyof typeof UNITS];
}

const duration = z.string().transform((text, context) => {
  try {
    return parseDuration(text);
  } catch (error) {
    context.addIssue({ code: 'custom', message: (error as Error).message });
    return z.NEVER;
  }
});

const count = z.int().min(1);

const fireSchema = z.union([
  z.literal('each').transform(() => ({ type: 'each' as const })),
  z
    .strictObject({
      count,
      within: duration,
      system_count: count.optional(),
      or_first_after: duration.optional(),
    })
    .transform(({ count, within, system_count, or_first_after }) => ({
      type: 'count' as const,
      count,
      withinMs: within,
      systemCount: system_count ?? count,
      ...(or_first_after !== undefined && { firstAfterMs: or_first_after }),
    })),
]);

const rowSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  kinds: z.array(securityEventKindSchema).min(1),
  match: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  fire: fireSchema,
  runbook: z.string().regex(/^docs\/ops\/[a-z0-9-]+\.md#[a-z0-9-]+$/, 'a section of docs/ops/*.md'),
});

const fileSchema = z
  .strictObject({
    dedupe: duration,
    delivery: z.strictObject({ email_per_hour: count, push_per_hour: count }),
    rows: z.array(rowSchema).min(1),
  })
  .superRefine(({ rows }, context) => {
    const ids = rows.map(({ id }) => id);
    const kinds = rows.flatMap((row) => row.kinds);
    for (const [name, values] of [
      ['row id', ids],
      ['kind', kinds],
    ] as [string, string[]][]) {
      const twice = values.filter((value, index) => values.indexOf(value) !== index);
      // A kind in two rows would send two alerts for one event.
      if (twice.length > 0)
        context.addIssue({ code: 'custom', message: `${name} twice: ${twice.join(', ')}` });
    }
  });

export type SecurityRow = z.infer<typeof rowSchema>;
export type Fire = SecurityRow['fire'];

export interface SecurityRules {
  /** After an alert, the same kind of the same device stays quiet this long. */
  dedupeMs: number;
  emailPerHour: number;
  pushPerHour: number;
  rows: SecurityRow[];
}

/** Throws with every problem of the file. */
export function parseSecurityRules(text: string): SecurityRules {
  const { dedupe, delivery, rows } = fileSchema.parse(parse(text));
  return {
    dedupeMs: dedupe,
    emailPerHour: delivery.email_per_hour,
    pushPerHour: delivery.push_per_hour,
    rows,
  };
}

/** The file in the repository. The worker image has it at ALERT_RULES_DIR. */
export const REPOSITORY_RULES_DIR = new URL('../../../../infra/alerts/', import.meta.url);

export async function loadSecurityRules(
  dir: string | URL = REPOSITORY_RULES_DIR,
): Promise<SecurityRules> {
  const base = typeof dir === 'string' ? new URL(`file://${dir.replace(/\/?$/, '/')}`) : dir;
  return parseSecurityRules(await readFile(new URL('security.yaml', base), 'utf8'));
}

/** How far before the evaluated span the rule needs events: the longest `within`. */
export const lookbackMs = ({ rows }: SecurityRules): number =>
  Math.max(0, ...rows.map(({ fire }) => (fire.type === 'count' ? fire.withinMs : 0)));

/** The kinds the rule reads. */
export const watchedKinds = ({ rows }: SecurityRules): SecurityEventKind[] =>
  rows.flatMap(({ kinds }) => kinds);
