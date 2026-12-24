// SPDX-License-Identifier: AGPL-3.0-only
// Replay tests of infra/alerts/security.yaml over the fixture streams (T0.8-20, F0.8 AC 10, 06-quality §8.3).
import { readFileSync } from 'node:fs';
import { securityEventKindSchema } from '@dawwen/core';
import { parse } from 'yaml';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { replay } from './replay.js';
import { parseDuration, parseSecurityRules, REPOSITORY_RULES_DIR } from './rules.js';

const rules = parseSecurityRules(
  readFileSync(new URL('security.yaml', REPOSITORY_RULES_DIR), 'utf8'),
);

/** `90s`, `1m5s`, `-8d`. */
function offset(text: string): number {
  const negative = text.startsWith('-');
  const parts = (negative ? text.slice(1) : text).match(/\d+[smhd]/g) ?? [];
  if (parts.join('') !== text.replace(/^-/, '')) throw new TypeError(`Not an offset: ${text}`);
  const total = parts.reduce((sum, part) => sum + parseDuration(part), 0);
  return negative ? -total : total;
}

const time = z.string().transform(offset);
const kind = securityEventKindSchema;
const device = z.string().regex(/^[a-z]$/);
const streamSchema = z.strictObject({
  row: z.string(),
  proves: z.enum(['fires-once', 'dedupe', 'silent']),
  title: z.string(),
  kind,
  system: z.boolean().default(false),
  run: time,
  events: z.array(
    z.strictObject({
      at: time,
      kind: kind.optional(),
      device: device.optional(),
      detail: z.record(z.string(), z.unknown()).default({}),
      repeat: z.int().min(1).default(1),
      every: time.optional(),
    }),
  ),
  fires: z.array(
    z.strictObject({
      at: time,
      kind: kind.optional(),
      device: device.optional(),
      events: z.int().optional(),
      repeats: z.int().default(0),
    }),
  ),
});

const streams = z
  .strictObject({ streams: z.array(streamSchema) })
  .parse(
    parse(readFileSync(new URL('tests/security-streams.yaml', REPOSITORY_RULES_DIR), 'utf8')),
  ).streams;

/** Letters of the fixtures as device ids. */
const deviceId = (letter: string | undefined) =>
  letter ? `0190a000-0000-7000-8000-${letter.charCodeAt(0).toString(16).padStart(12, '0')}` : null;

describe.each(
  streams.map(
    (stream) => [`[F0.8-AC10] ${stream.row} (${stream.proves}): ${stream.title}`, stream] as const,
  ),
)('%s', (_, stream) => {
  test('fires exactly as the fixture says', () => {
    const events = stream.events.flatMap(
      ({ at, kind: own, device: letter, detail, repeat, every = 0 }) =>
        Array.from({ length: repeat }, (__, index) => ({
          at: at + index * every,
          kind: own ?? stream.kind,
          device_id: deviceId(letter),
          detail,
        })),
    );
    const fired = replay(rules, { events, runFor: stream.run, system: stream.system });
    expect(fired).toEqual(
      stream.fires.map(({ at, kind: own, device: letter, events: count, repeats }) => ({
        at,
        rule: stream.row,
        kind: own ?? stream.kind,
        deviceId: deviceId(letter),
        events: count ?? (expect.any(Number) as number),
        repeats,
      })),
    );
  });
});

describe('[F0.8-AC10] every row of security.yaml', () => {
  test.each(rules.rows.map(({ id }) => id))(
    '%s has streams that prove it fires once, dedupes and stays silent',
    (id) => {
      const proven = new Set(streams.filter(({ row }) => row === id).map(({ proves }) => proves));
      expect([...proven].sort()).toEqual(['dedupe', 'fires-once', 'silent']);
    },
  );

  test('no stream names a row that does not exist', () => {
    const ids = rules.rows.map(({ id }) => id);
    expect(streams.filter(({ row }) => !ids.includes(row)).map(({ row }) => row)).toEqual([]);
  });

  // Every kind, not only the ones the fixtures name: a kind added to a row is covered at once.
  test.each(rules.rows.flatMap((row) => row.kinds.map((kind) => [row.id, kind, row] as const)))(
    '%s: %s fires once at its threshold and not below it',
    (_, kind, row) => {
      const { fire } = row;
      const threshold = fire.type === 'each' ? 1 : fire.count;
      const event = (index: number) => ({
        at: 1_000 + index * 1_000,
        kind,
        device_id: deviceId('a'),
        detail: { ...row.match },
      });
      const at = (count: number) => Array.from({ length: count }, (__, index) => event(index));
      // History a day old, so that `or_first_after` does not fire below the threshold.
      const history =
        fire.type === 'count' && fire.firstAfterMs ? [{ ...event(0), at: -86_400_000 }] : [];
      expect(
        replay(rules, { events: [...history, ...at(threshold)], runFor: 3_600_000 }),
      ).toHaveLength(1);
      expect(
        replay(rules, { events: [...history, ...at(threshold - 1)], runFor: 3_600_000 }),
      ).toHaveLength(0);
    },
  );
});
