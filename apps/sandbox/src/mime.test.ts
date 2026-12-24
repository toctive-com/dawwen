// SPDX-License-Identifier: AGPL-3.0-only
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_LIMITS, type MimeRequest, parsedMailSchema } from '@dawwen/core';
import { afterEach, describe, expect, test } from 'vitest';
import { declaredType, displayName, headerText, parseMail } from './mime.js';
import { Rejection } from './outcome.js';
import { jobDirectories, nestedMail } from './testing/media.js';

const request: MimeRequest = { op: 'mime.parse', limits: DEFAULT_LIMITS['mime.parse'] };
const directories: { remove(): void }[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) directory.remove();
});

async function run(mail: string | Buffer, limits: Partial<MimeRequest['limits']> = {}) {
  const paths = jobDirectories();
  directories.push(paths);
  writeFileSync(paths.input, mail);
  try {
    const done = await parseMail({ ...request, limits: { ...request.limits, ...limits } }, paths);
    const message = parsedMailSchema.parse(
      JSON.parse(readFileSync(join(paths.outDir, 'message.json'), 'utf8')),
    );
    return { done, message, outDir: paths.outDir };
  } catch (error) {
    if (error instanceof Rejection) return { rejected: error.reason };
    throw error;
  }
}

const MAIL = [
  'From: "Made Up" <sender@example.com>',
  'To: one@example.com, Team: two@example.org, three@example.net;',
  'Subject: =?UTF-8?B?2YXYsdit2KjYpw==?= hello',
  'Date: Tue, 22 Dec 2026 10:00:00 +0200',
  'Message-ID: <id@example.com>',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="outer"',
  '',
  '--outer',
  'Content-Type: multipart/alternative; boundary="alt"',
  '',
  '--alt',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<p>Hi <img src="http://example.invalid/track.png"></p><script>alert(1)</script>',
  '--alt--',
  '--outer',
  'Content-Type: application/x-made-up; name="../../etc/passwd"',
  'Content-Disposition: attachment; filename="../../etc/passwd"',
  'Content-Transfer-Encoding: base64',
  '',
  Buffer.from('opaque bytes').toString('base64'),
  '--outer',
  'Content-Type: <script>; name="note.txt"',
  'Content-Disposition: attachment; filename="note.txt"',
  '',
  'text attachment',
  '--outer--',
  '',
].join('\r\n');

test('a mail becomes plain text, addresses and opaque attachments', async () => {
  const result = await run(MAIL);
  expect(result.message).toEqual({
    subject: 'مرحبا hello',
    from: 'Made Up <sender@example.com>',
    to: ['one@example.com', 'two@example.org', 'three@example.net'],
    date: '2026-12-22T08:00:00.000Z',
    message_id: '<id@example.com>',
    text: 'Hi',
    attachments: [
      {
        file: 'attachment-1',
        filename: '.._.._etc_passwd',
        declared_type: 'application/x-made-up',
        bytes: 12,
      },
      {
        file: 'attachment-2',
        filename: 'note.txt',
        declared_type: 'application/octet-stream',
        bytes: 15,
      },
    ],
  });
  expect(readFileSync(join(result.outDir ?? '', 'attachment-1'), 'utf8')).toBe('opaque bytes');
  expect(readdirSync(result.outDir ?? '').sort()).toEqual([
    'attachment-1',
    'attachment-2',
    'message.json',
  ]);
  expect(result.done?.outputs.map(({ name, type }) => [name, type])).toEqual([
    ['message.json', 'application/json'],
    ['attachment-1', 'application/octet-stream'],
    ['attachment-2', 'application/octet-stream'],
  ]);
});

describe('[F0.6-AC10] a hostile mail is refused within its limits', () => {
  test('nested more than 10 levels deep', async () => {
    expect(await run(nestedMail(9))).toMatchObject({ message: { text: 'part 0' } });
    expect(await run(nestedMail(12))).toEqual({ rejected: 'too_deep' });
  });

  test('more than 50 parts', async () => {
    expect(await run(nestedMail(1, 60))).toEqual({ rejected: 'too_many_parts' });
  });

  test('headers over their cap', async () => {
    const mail = `Subject: ${'x'.repeat(2000)}\r\nX-Filler: ${'y'.repeat(4000)}\r\n\r\nbody`;
    expect(await run(mail, { header_bytes: 1024 })).toEqual({ rejected: 'headers_too_large' });
  });

  test('attachments over the output cap', async () => {
    expect(await run(MAIL, { output_bytes: 20 })).toEqual({ rejected: 'output_too_large' });
  });
});

test('header values are one bounded line, file names have no directories, types look like types', () => {
  expect(headerText('a\r\n b\u0007c', 100)).toBe('a bc');
  expect(headerText('long', 2)).toBe('lo');
  expect(headerText('  ', 10)).toBeNull();
  expect(displayName('..')).toBeNull();
  expect(displayName('a/b\\c.pdf')).toBe('a_b_c.pdf');
  expect(displayName(null)).toBeNull();
  expect(declaredType(' Image/PNG ')).toBe('image/png');
  expect(declaredType('text/html; charset=utf-8')).toBe('application/octet-stream');
});
