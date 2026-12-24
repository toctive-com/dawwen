// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { SUBJECTS } from './messages.js';
import {
  loadSecurityRules,
  lookbackMs,
  parseDuration,
  parseSecurityRules,
  REPOSITORY_RULES_DIR,
  watchedKinds,
} from './rules.js';

const text = readFileSync(new URL('security.yaml', REPOSITORY_RULES_DIR), 'utf8');
const repository = new URL('../../', REPOSITORY_RULES_DIR);

const minimal = (row: string) => `
dedupe: 1h
delivery: { email_per_hour: 20, push_per_hour: 3 }
rows:
${row}
`;

test('reads durations', () => {
  expect(parseDuration('90s')).toBe(90_000);
  expect(parseDuration('15m')).toBe(900_000);
  expect(parseDuration('1h')).toBe(3_600_000);
  expect(parseDuration('7d')).toBe(604_800_000);
  for (const wrong of ['0m', '15', '1.5h', 'm', '-1h'])
    expect(() => parseDuration(wrong)).toThrow();
});

describe('infra/alerts/security.yaml', () => {
  const rules = parseSecurityRules(text);

  test('[F0.8-AC10] has the thresholds of 06-quality §8.3', () => {
    expect(rules.dedupeMs).toBe(3_600_000);
    const fire = Object.fromEntries(rules.rows.map(({ id, fire }) => [id, fire]));
    expect(fire).toEqual({
      'token-reuse': { type: 'each' },
      'capture-credential-reuse': { type: 'each' },
      'probe-credential-misuse': { type: 'each' },
      grants: { type: 'each' },
      'sign-in-failures': { type: 'count', count: 5, withinMs: 900_000, systemCount: 20 },
      'rejected-inbound': {
        type: 'count',
        count: 10,
        withinMs: 600_000,
        systemCount: 10,
        firstAfterMs: 604_800_000,
      },
      'rate-limit': { type: 'count', count: 50, withinMs: 600_000, systemCount: 50 },
    });
    expect(lookbackMs(rules)).toBe(900_000);
  });

  test('watches every kind that 06-quality §8.3 names', () => {
    expect(watchedKinds(rules).toSorted()).toEqual(
      [
        'auth.refresh_reuse_revoked',
        'device.capture_credential_revoked',
        'device.probe_credential_rejected',
        'auth.passkey_registered',
        'auth.oauth_linked',
        'auth.email_changed',
        'device.capture_credential_issued',
        'device.probe_credential_issued',
        'device.probe_credential_rotated',
        'whatsapp.bridge_paired',
        'whatsapp.bridge_repaired',
        'whatsapp.bridge_enabled',
        'whatsapp.owner_number_changed',
        'email.inbox_created',
        'email.inbox_rotated',
        'calendar.account_connected',
        'auth.magic_link_verify_failed',
        'auth.sign_in_failed',
        'auth.step_up_failed',
        'whatsapp.webhook_signature_failed',
        'whatsapp.webhook_channel_mismatch',
        'whatsapp.button_payload_rejected',
        'email.suspicious_rejected',
        'rate_limit.exceeded',
      ].toSorted(),
    );
  });

  test.each(rules.rows.map((row) => [row.id, row] as const))(
    '%s has a subject and a runbook section',
    (id, row) => {
      expect(SUBJECTS[id]).toBeDefined();
      const [file = '', anchor = ''] = row.runbook.split('#');
      const path = fileURLToPath(new URL(file, repository));
      expect(existsSync(path)).toBe(true);
      const headings = [...readFileSync(path, 'utf8').matchAll(/^#{2,4} (.+)$/gm)].map(
        ([, title = '']) =>
          title
            .toLowerCase()
            .replace(/[^a-z0-9 -]/g, '')
            .replace(/ /g, '-'),
      );
      expect(headings).toContain(anchor);
    },
  );

  test('is what the worker loads', async () => {
    await expect(loadSecurityRules()).resolves.toEqual(rules);
    await expect(loadSecurityRules(fileURLToPath(REPOSITORY_RULES_DIR))).resolves.toEqual(rules);
  });
});

describe('refuses a file', () => {
  test.each([
    [
      'an unknown kind',
      '  - { id: a, kinds: [auth.nothing], fire: each, runbook: docs/ops/x.md#y }',
    ],
    [
      'a wrong duration',
      '  - { id: a, kinds: [auth.sign_in], fire: { count: 2, within: 5 }, runbook: docs/ops/x.md#y }',
    ],
    [
      'a runbook outside docs/ops',
      '  - { id: a, kinds: [auth.sign_in], fire: each, runbook: README.md }',
    ],
    [
      'an unknown key',
      '  - { id: a, kinds: [auth.sign_in], fire: each, runbook: docs/ops/x.md#y, when: now }',
    ],
    [
      'a kind in two rows',
      `  - { id: a, kinds: [auth.sign_in], fire: each, runbook: docs/ops/x.md#y }
  - { id: b, kinds: [auth.sign_in], fire: each, runbook: docs/ops/x.md#y }`,
    ],
    [
      'a row id twice',
      `  - { id: a, kinds: [auth.sign_in], fire: each, runbook: docs/ops/x.md#y }
  - { id: a, kinds: [auth.logout], fire: each, runbook: docs/ops/x.md#y }`,
    ],
  ])('with %s', (_, row) => {
    expect(() => parseSecurityRules(minimal(row))).toThrow();
  });

  test('accepts a minimal one', () => {
    const rules = parseSecurityRules(
      minimal(
        '  - { id: a, kinds: [auth.sign_in], fire: { count: 2, within: 5m }, runbook: docs/ops/x.md#y }',
      ),
    );
    expect(rules.rows[0]?.fire).toEqual({
      type: 'count',
      count: 2,
      withinMs: 300_000,
      systemCount: 2,
    });
  });
});
