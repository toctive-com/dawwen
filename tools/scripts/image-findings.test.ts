// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { decodersIn, findingsOf, waiversSchema } from './image-findings.js';

const match = (id: string, severity: string, state: string) => ({
  vulnerability: { id, severity, fix: { state, versions: state === 'fixed' ? ['2.0'] : [] } },
  artifact: { name: 'openssl', version: '1.0' },
});

test('a serious problem blocks when a fix exists', () => {
  const scan = {
    matches: [
      match('CVE-1', 'Critical', 'fixed'),
      match('CVE-1', 'Critical', 'fixed'),
      match('CVE-2', 'High', 'wont-fix'),
      match('CVE-3', 'High', 'not-fixed'),
      match('CVE-4', 'Medium', 'fixed'),
    ],
  };
  expect(findingsOf(scan, [], '2026-12-19')).toEqual({
    blocking: ['CVE-1 Critical: openssl 1.0, fixed in 2.0'],
    waived: [],
    withoutFix: 2,
  });
});

test('a waiver holds until its last day', () => {
  const scan = { matches: [match('CVE-1', 'High', 'fixed')] };
  const waivers = [{ id: 'CVE-1', reason: 'The function is never called', until: '2026-12-19' }];
  expect(findingsOf(scan, waivers, '2026-12-19')).toMatchObject({ blocking: [] });
  expect(findingsOf(scan, waivers, '2026-12-19').waived).toHaveLength(1);
  expect(findingsOf(scan, waivers, '2026-12-20').blocking).toHaveLength(1);
});

test('the waivers of the repository have an id, a reason and an end', () => {
  const file = join(import.meta.dirname, '../../security/waivers.json');
  expect(() => waiversSchema.parse(JSON.parse(readFileSync(file, 'utf8')))).not.toThrow();
  expect(waiversSchema.safeParse([{ id: 'CVE-1', reason: 'later' }]).success).toBe(false);
});

test('programs that open files from outside are recognised', () => {
  const names = ['ffmpeg', 'libavcodec61', '@img/sharp-linux-x64', 'libwebp7', 'postal-mime'];
  const artifacts = [...names, 'mime', 'zod', 'libc6', 'avvio'].map((name) => ({ name }));
  expect(decodersIn({ artifacts })).toEqual(names);
});
