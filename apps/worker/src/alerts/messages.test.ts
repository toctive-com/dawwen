// SPDX-License-Identifier: AGPL-3.0-only
import { createWriter, renderEmail } from '@dawwen/notify';
import { describe, expect, test } from 'vitest';
import type { Candidate } from './evaluate.js';
import { alertEmail, summaryEmail } from './messages.js';
import type { SecurityRow } from './rules.js';

const row: SecurityRow = {
  id: 'token-reuse',
  kinds: ['auth.refresh_reuse_revoked'],
  fire: { type: 'each' },
  runbook: 'docs/ops/security-alerts.md#token-reuse',
};
const alert: Candidate = {
  rule: row,
  kind: 'auth.refresh_reuse_revoked',
  deviceId: '0190a000-0000-7000-8000-000000000061',
  firstEventAt: new Date('2026-12-24T08:00:00Z'),
  lastEventAt: new Date('2026-12-24T08:05:00Z'),
  events: 3,
  newEvents: 3,
  ipHash: Buffer.from('a1b2c3d4e5f6', 'hex'),
};
const links = {
  devices: 'https://app.example.com/settings/devices',
  runbooks: 'https://github.com/example/dawwen/blob/main/',
};
const writer = (locale: 'ar' | 'en') =>
  createWriter({ locale, numerals: 'latn', gender: null, timeZone: 'Africa/Cairo' });

describe('[F0.8-AC9] security alert emails', () => {
  test('name the kind, the time, the device, the network, the devices screen and the runbook', () => {
    const { subject, text } = renderEmail(writer('en'), alertEmail(writer('en'), alert, links));
    expect(subject).toBe('An old sign-in token was used');
    expect(text).toContain('What: auth.refresh_reuse_revoked');
    expect(text).toContain('When: Thursday, December 24, 2026 10:05 AM');
    expect(text).toContain('Device: 0190a000');
    expect(text).toContain('Network: a1b2c3d4');
    expect(text).toContain('Events: 3');
    expect(text).toContain(
      'https://github.com/example/dawwen/blob/main/docs/ops/security-alerts.md#token-reuse',
    );
    expect(text).toContain('https://app.example.com/settings/devices');
  });

  test('are written in Arabic for an Arabic reader', () => {
    const { subject, html } = renderEmail(writer('ar'), alertEmail(writer('ar'), alert, links));
    expect(subject).toBe('استُخدم رمز دخول قديم');
    expect(html).toContain('dir="rtl"');
  });

  test('say when an alert is not about one device, and fall back for a row without a subject', () => {
    const tenantWide = {
      ...alert,
      deviceId: null,
      ipHash: null,
      events: 1,
      rule: { ...row, id: 'new-row' },
    };
    const { subject, text } = renderEmail(
      writer('en'),
      alertEmail(writer('en'), tenantWide, links),
    );
    expect(subject).toBe('Security alert');
    expect(text).toContain('Device: not one device');
    expect(text).not.toContain('Network:');
    expect(text).not.toContain('Events:');
  });

  test('the summary lists every alert it stands for', () => {
    const second = { ...alert, kind: 'auth.passkey_registered' as const };
    const { subject, text } = renderEmail(
      writer('en'),
      summaryEmail(writer('en'), [alert, second], links),
    );
    expect(subject).toBe('2 more security alerts');
    expect(text).toContain('auth.refresh_reuse_revoked: Thursday, December 24, 2026 10:05 AM');
    expect(text).toContain('auth.passkey_registered: ');
    expect(renderEmail(writer('ar'), summaryEmail(writer('ar'), [alert], links)).subject).toBe(
      'تنبيه أمني آخر',
    );
  });
});
