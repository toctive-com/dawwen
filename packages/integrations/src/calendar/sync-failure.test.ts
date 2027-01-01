// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  classifySyncFailure,
  type SyncFailureAction,
  type SyncFailureInput,
} from './sync-failure.js';

// Fabricated from the shapes in the providers' public docs (no live calls, T4.6-01). The adapters of T4.6-04/-05/-11
// turn each body into `SyncFailureInput`; these cases pin what the sync job then does.
const cases: readonly (readonly [string, SyncFailureInput, SyncFailureAction])[] = [
  // Google
  [
    'Google 410 on an old syncToken',
    { provider: 'google', status: 410, reason: 'fullSyncRequired' },
    'full_resync',
  ],
  ['Google 410 without a reason', { provider: 'google', status: 410 }, 'full_resync'],
  [
    'Google 401 (access token refused)',
    { provider: 'google', status: 401, reason: 'authError' },
    'reconsent',
  ],
  [
    'Google refresh after the 7-day testing expiry',
    { provider: 'google', status: 400, reason: 'invalid_grant' },
    'reconsent',
  ],
  [
    'Google 403 rate limit',
    { provider: 'google', status: 403, reason: 'rateLimitExceeded' },
    'retry',
  ],
  [
    'Google 403 user rate limit',
    { provider: 'google', status: 403, reason: 'userRateLimitExceeded' },
    'retry',
  ],
  [
    'Google 403 forbidden calendar',
    { provider: 'google', status: 403, reason: 'forbidden' },
    'fail',
  ],
  ['Google 429', { provider: 'google', status: 429 }, 'retry'],
  ['Google 503', { provider: 'google', status: 503 }, 'retry'],
  ['Google 404 calendar gone', { provider: 'google', status: 404, reason: 'notFound' }, 'fail'],
  // Microsoft Graph
  [
    'Graph syncStateNotFound',
    { provider: 'microsoft', status: 400, reason: 'syncStateNotFound' },
    'full_resync',
  ],
  [
    'Graph SyncStateNotFound (case varies)',
    { provider: 'microsoft', status: 404, reason: 'SyncStateNotFound' },
    'full_resync',
  ],
  ['Graph 410 with an empty $deltatoken', { provider: 'microsoft', status: 410 }, 'full_resync'],
  [
    'Graph 401 InvalidAuthenticationToken',
    { provider: 'microsoft', status: 401, reason: 'InvalidAuthenticationToken' },
    'reconsent',
  ],
  [
    'Graph refresh refused',
    { provider: 'microsoft', status: 400, reason: 'invalid_grant' },
    'reconsent',
  ],
  [
    'Graph 429 throttled',
    { provider: 'microsoft', status: 429, reason: 'TooManyRequests' },
    'retry',
  ],
  ['Graph 504', { provider: 'microsoft', status: 504 }, 'retry'],
  [
    'Graph 400 other',
    { provider: 'microsoft', status: 400, reason: 'ErrorInvalidRequest' },
    'fail',
  ],
  [
    'Graph 5xx with a cursor code is not a resync',
    { provider: 'microsoft', status: 500, reason: 'syncStateNotFound' },
    'retry',
  ],
  // CalDAV
  [
    'CalDAV 403 DAV:valid-sync-token',
    { provider: 'caldav', status: 403, reason: 'valid-sync-token' },
    'full_resync',
  ],
  [
    'CalDAV 409 DAV:valid-sync-token',
    { provider: 'caldav', status: 409, reason: 'valid-sync-token' },
    'full_resync',
  ],
  [
    'CalDAV 403 other precondition',
    { provider: 'caldav', status: 403, reason: 'need-privileges' },
    'fail',
  ],
  ['CalDAV 401 revoked app password', { provider: 'caldav', status: 401 }, 'reconsent'],
  ['CalDAV 503', { provider: 'caldav', status: 503 }, 'retry'],
];

describe('classifySyncFailure', () => {
  test.each(cases)('%s', (_name, input, action) => {
    expect(classifySyncFailure(input)).toBe(action);
  });
});
