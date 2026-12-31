// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { graphDeltaNeedsRebaseline, serverWindow } from './window.js';

const at = (iso: string) => new Date(iso);

describe('serverWindow', () => {
  test('runs from 60 days before to 180 days after the UTC day of now', () => {
    const w = serverWindow(at('2027-03-10T22:15:00Z'));
    expect(w.start.toISOString()).toBe('2027-01-09T00:00:00.000Z');
    expect(w.end.toISOString()).toBe('2027-09-06T00:00:00.000Z');
  });

  test('is the same range all day long', () => {
    expect(serverWindow(at('2027-03-10T00:00:00Z'))).toEqual(
      serverWindow(at('2027-03-10T23:59:59.999Z')),
    );
  });
});

describe('graphDeltaNeedsRebaseline', () => {
  const baseline = serverWindow(at('2027-03-10T12:00:00Z'));

  test('a token made today is fine', () => {
    expect(graphDeltaNeedsRebaseline(baseline, at('2027-03-10T18:00:00Z'))).toBe(false);
  });

  test('a token 7 days behind is still fine', () => {
    expect(graphDeltaNeedsRebaseline(baseline, at('2027-03-17T12:00:00Z'))).toBe(false);
  });

  test('a token 8 days behind needs a new baseline', () => {
    expect(graphDeltaNeedsRebaseline(baseline, at('2027-03-18T12:00:00Z'))).toBe(true);
  });

  test('a token whose range starts after the window (clock moved back) needs a new baseline', () => {
    expect(graphDeltaNeedsRebaseline(baseline, at('2027-03-01T12:00:00Z'))).toBe(true);
  });

  test('the slack can be set', () => {
    expect(graphDeltaNeedsRebaseline(baseline, at('2027-03-12T12:00:00Z'), 1)).toBe(true);
  });
});
