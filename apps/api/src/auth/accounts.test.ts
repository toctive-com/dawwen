// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { acceptsInvite, INVITE_DAYS, isTimeZone, issueInvite } from './accounts.js';
import { createHasher } from './secrets.js';

const hasher = createHasher(randomBytes(32));
const now = new Date('2026-12-23T10:00:00Z');
const later = (days: number) => new Date(now.getTime() + days * 86_400_000);

test.each(['Africa/Cairo', 'Europe/Berlin', 'America/Argentina/Buenos_Aires', 'UTC'])(
  'knows the zone %s',
  (zone) => {
    expect(isTimeZone(zone)).toBe(true);
  },
);

test.each(['', 'Cairo', 'Africa/Nowhere', '+02:00', 'Africa/Cairo; DROP', '../etc'])(
  'refuses the zone "%s"',
  (zone) => {
    expect(isTimeZone(zone)).toBe(false);
  },
);

test('an invite works for its email until it expires', () => {
  const invite = issueInvite(hasher, 'new@example.com', now);
  expect(invite).toMatch(/^\d+\.[\w-]{43}$/);
  expect(acceptsInvite(hasher, 'new@example.com', invite, now)).toBe(true);
  // Emails are compared without case, like the database does (citext).
  expect(acceptsInvite(hasher, ' NEW@example.com', invite, later(INVITE_DAYS - 1))).toBe(true);
  expect(acceptsInvite(hasher, 'new@example.com', invite, later(INVITE_DAYS))).toBe(false);
});

test('an invite cannot be moved, changed or made with another key', () => {
  const invite = issueInvite(hasher, 'new@example.com', now, 1);
  const [expiry, signature] = invite.split('.') as [string, string];
  expect(acceptsInvite(hasher, 'other@example.com', invite, now)).toBe(false);
  // A later expiry is another signature.
  expect(
    acceptsInvite(hasher, 'new@example.com', `${Number(expiry) + 86_400}.${signature}`, now),
  ).toBe(false);
  const foreign = issueInvite(createHasher(randomBytes(32)), 'new@example.com', now);
  expect(acceptsInvite(hasher, 'new@example.com', foreign, now)).toBe(false);
  for (const broken of [undefined, '', 'x', `${expiry}.`, `.${signature}`, `${invite}x`]) {
    expect(acceptsInvite(hasher, 'new@example.com', broken, now)).toBe(false);
  }
});
