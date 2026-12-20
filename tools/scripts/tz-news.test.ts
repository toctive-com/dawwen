// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { concernsEgypt, newerReleases } from './tz-news.js';

const NEWS = `News for the tz database

Release 2026c - 2026-10-27 23:16:49 -0700

  Briefly:
    Cuba stays on -04.

  Changes to future timestamps

    Cuba will not fall back
    to -05.

  Changes to past timestamps

    Egypt ended DST a day earlier in 1965.


Release 2026b - 2026-04-01 10:00:00 -0700

  Changes to future timestamps

    Egypt's summer time
    starts a week later.


Release 2026a - 2026-01-01 10:00:00 -0800

  Changes to code

    None.
`;

test('lists the newer releases with what they change for the future', () => {
  const releases = newerReleases(NEWS, '2026a');
  expect(releases).toEqual([
    { version: '2026c', future: 'Cuba will not fall back\n    to -05.' },
    { version: '2026b', future: "Egypt's summer time\n    starts a week later." },
  ]);
  // A change to the past does not matter.
  expect(releases.map(concernsEgypt)).toEqual([false, true]);
  expect(newerReleases(NEWS, '2026b')).toHaveLength(1);
  expect(newerReleases(NEWS, '2026c')).toEqual([]);
});

test('a title that names the past and the future', () => {
  const news = NEWS.replace('to future timestamps', 'to past and future timestamps');
  expect(newerReleases(news, '2026b')).toEqual(newerReleases(NEWS, '2026b'));
});

test('a release without changes for the future', () => {
  const news = NEWS.replaceAll('2026a', '2025z').replace('Release 2026b', 'Release 2026a');
  expect(newerReleases(`${news}\nRelease 2025y - x\n`, '2025y').at(-1)).toEqual({
    version: '2025z',
    future: '',
  });
});

test('an unknown version is an error, not good news', () => {
  expect(() => newerReleases(NEWS, '2024a')).toThrow('no release 2024a');
  expect(() => newerReleases('<html>', '2026a')).toThrow('no release 2026a');
});
