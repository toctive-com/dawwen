// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import {
  decoderFilesIn,
  decodersIn,
  findingsOf,
  missingIn,
  waiversSchema,
} from './image-findings.js';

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
      match('CVE-5', 'Unknown', 'fixed'),
    ],
  };
  expect(findingsOf(scan, [], '2026-12-19')).toEqual({
    blocking: [
      'CVE-1 Critical: openssl 1.0, fixed in 2.0',
      'CVE-5 Unknown: openssl 1.0, fixed in 2.0',
    ],
    waived: [],
    withoutFix: 2,
  });
});

test('a waiver holds for one package, until its last day', () => {
  const scan = { matches: [match('CVE-1', 'High', 'fixed')] };
  const waiver = { id: 'CVE-1', package: 'openssl', reason: 'Never called', until: '2026-12-19' };
  const waivers = [waiver];
  expect(findingsOf(scan, waivers, '2026-12-19')).toMatchObject({ blocking: [] });
  expect(findingsOf(scan, waivers, '2026-12-19').waived).toHaveLength(1);
  expect(findingsOf(scan, waivers, '2026-12-20').blocking).toHaveLength(1);
  const other = [{ ...waiver, package: 'zlib' }];
  expect(findingsOf(scan, other, '2026-12-19').blocking).toHaveLength(1);
  const endless = [{ ...waiver, until: '2099-01-01' }];
  expect(findingsOf(scan, endless, '2026-12-19').blocking).toHaveLength(1);
});

test('the waivers of the repository have an id, a reason and an end', () => {
  const file = join(import.meta.dirname, '../../security/waivers.json');
  expect(() => waiversSchema.parse(JSON.parse(readFileSync(file, 'utf8')))).not.toThrow();
  expect(waiversSchema.safeParse([{ id: 'CVE-1', reason: 'later' }]).success).toBe(false);
});

test('programs that open files from outside are recognised', () => {
  const names = [
    ...['ffmpeg', 'ffprobe-static', '@ffprobe-installer/linux-x64', 'libavcodec61'],
    ...['@img/sharp-linux-x64', '@napi-rs/canvas', '@jimp/core', 'libwebp7', 'libopenjp2-7'],
    ...['heic-decode', 'upng-js', 'postal-mime', 'mailsplit', 'libgd3'],
  ];
  const others = ['mime', 'zod', 'libc6', 'avvio', 'libgdbm6t64', 'libgdbm-compat4t64'];
  const artifacts = [...names, ...others].map((name) => ({ name }));
  expect(decodersIn({ artifacts })).toEqual(names);
});

test('an incomplete list of packages is noticed', () => {
  expect(missingIn('worker', { artifacts: [] })).toEqual(['libc6', '@nestjs/core', 'pg-boss']);
  const artifacts = ['libc6', '@nestjs/core', 'zod'].map((name) => ({ name }));
  expect(missingIn('api', { artifacts })).toEqual([]);
  expect(missingIn('new', { artifacts })).not.toEqual([]);
});

test('[F0.7-AC19] decoders are found by their files too, also those no package names', () => {
  const decoders = [
    'usr/local/bin/ffmpeg',
    'usr/local/bin/ffprobe',
    'usr/lib/x86_64-linux-gnu/libavcodec.so.61',
    'usr/lib/x86_64-linux-gnu/libvips.so.42.17.1',
    'app/node_modules/.pnpm/sharp@0.35.6/node_modules/sharp/lib/index.js',
    'app/node_modules/@img/sharp-libvips-linux-x64/lib/libvips-cpp.so.8.18.8',
    'app/node_modules/.pnpm/postal-mime@4.2.1/node_modules/postal-mime/dist/esm/index.js',
  ];
  const others = [
    'nodejs/bin/node',
    'usr/share/doc/ffmpeg-docs/README',
    'app/node_modules/pg-boss/package.json',
    'usr/lib/x86_64-linux-gnu/libgdbm.so.6',
    'app/dist/sandbox/spool-client.js',
  ];
  expect(decoderFilesIn([...decoders, ...others])).toEqual(decoders);
});
