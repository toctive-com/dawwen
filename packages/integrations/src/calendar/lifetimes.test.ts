// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  googleConsentWindow,
  requestedWatchExpiry,
  watchRenewalAt,
  watchState,
  type WatchLease,
} from './lifetimes.js';

const at = (iso: string) => new Date(iso);

describe('requestedWatchExpiry', () => {
  test('Google asks for the documented 7-day default ttl', () => {
    expect(requestedWatchExpiry('google', at('2027-01-01T00:00:00Z')).toISOString()).toBe(
      '2027-01-08T00:00:00.000Z',
    );
  });

  test('Graph asks one minute under the 10 080-minute maximum for Outlook events', () => {
    expect(requestedWatchExpiry('microsoft', at('2027-01-01T00:00:00Z')).toISOString()).toBe(
      '2027-01-07T23:59:00.000Z',
    );
  });
});

describe('watchRenewalAt', () => {
  test('a full week is renewed a day before it ends', () => {
    const lease = { createdAt: at('2027-01-01T00:00:00Z'), expiresAt: at('2027-01-08T00:00:00Z') };
    expect(watchRenewalAt(lease).toISOString()).toBe('2027-01-07T00:00:00.000Z');
  });

  test('a grant shorter than asked is renewed at half its life', () => {
    // A provider may cap the lifetime below the request; the granted expiry is what counts.
    const lease = { createdAt: at('2027-01-01T00:00:00Z'), expiresAt: at('2027-01-01T06:00:00Z') };
    expect(watchRenewalAt(lease).toISOString()).toBe('2027-01-01T03:00:00.000Z');
  });

  test('a lease that expires before it was created is due at its expiry', () => {
    const lease = { createdAt: at('2027-01-02T00:00:00Z'), expiresAt: at('2027-01-01T00:00:00Z') };
    expect(watchRenewalAt(lease).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('watchState', () => {
  const lease: WatchLease = {
    createdAt: at('2027-01-01T00:00:00Z'),
    expiresAt: at('2027-01-08T00:00:00Z'),
  };

  test.each([
    ['2027-01-03T12:00:00Z', 'healthy'],
    ['2027-01-06T23:59:59.999Z', 'healthy'],
    ['2027-01-07T00:00:00Z', 'renew'],
    ['2027-01-07T23:59:59.999Z', 'renew'],
    ['2027-01-08T00:00:00Z', 'expired'],
    ['2027-01-20T00:00:00Z', 'expired'],
  ] as const)('at %s it is %s', (now, state) => {
    expect(watchState(lease, at(now))).toBe(state);
  });
});

describe('googleConsentWindow', () => {
  test('testing mode: the token dies 7 days after issue and the banner shows a day before', () => {
    expect(googleConsentWindow(at('2027-01-01T09:30:00Z'), true)).toEqual({
      expiresAt: at('2027-01-08T09:30:00Z'),
      bannerFrom: at('2027-01-07T09:30:00Z'),
    });
  });

  test('a published app has no timer', () => {
    expect(googleConsentWindow(at('2027-01-01T09:30:00Z'), false)).toBeNull();
  });
});
