// SPDX-License-Identifier: AGPL-3.0-only
// Synthetic media for the tests: generated here, never taken from anyone (the repository is public).
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { JobPaths } from '../outcome.js';

/** A WAV file of a sine tone: 8-bit mono at 8 kHz keeps even ten minutes small. */
export function wav(seconds: number, rate = 8000): Buffer {
  const samples = Math.round(seconds * rate);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + samples, 4);
  header.write('WAVEfmt ', 8, 'latin1');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate, 28); // bytes per second
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(samples, 40);
  const data = Buffer.alloc(samples);
  for (let index = 0; index < samples; index += 1) {
    data[index] = 128 + Math.round(60 * Math.sin((2 * Math.PI * 440 * index) / rate));
  }
  return Buffer.concat([header, data]);
}

/** A Sun `.au` file: valid audio in a container that is not on the allow-list. */
export function au(seconds: number): Buffer {
  const header = Buffer.alloc(24);
  header.write('.snd', 0, 'latin1');
  header.writeUInt32BE(24, 4);
  header.writeUInt32BE(seconds * 8000, 8);
  header.writeUInt32BE(2, 12); // 8-bit linear PCM
  header.writeUInt32BE(8000, 16);
  header.writeUInt32BE(1, 20);
  return Buffer.concat([header, Buffer.alloc(seconds * 8000, 0)]);
}

/** A mail of `parts` text parts, nested `depth` levels deep. */
export function nestedMail(depth: number, parts = 1): string {
  const lines = ['From: Sender <sender@example.com>', 'To: someone@example.com', 'Subject: Nested'];
  const open = (level: number): string[] => {
    if (level === depth) {
      return Array.from({ length: parts }, (_, index) => [
        `--b${level}`,
        'Content-Type: text/plain',
        '',
        `part ${index}`,
      ]).flat();
    }
    return [
      `--b${level}`,
      `Content-Type: multipart/mixed; boundary="b${level + 1}"`,
      '',
      ...open(level + 1),
      `--b${level + 1}--`,
    ];
  };
  return [
    ...lines,
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="b0"',
    '',
    ...open(0),
    '--b0--',
    '',
  ].join('\r\n');
}

/** A fresh `in/`, `out/` and work directory for one job. */
export function jobDirectories(): JobPaths & { root: string; remove(): void } {
  const root = mkdtempSync(join(tmpdir(), 'dawwen-sandbox-'));
  const paths = {
    input: join(root, 'input'),
    outDir: join(root, 'out'),
    workDir: join(root, 'work'),
  };
  mkdirSync(paths.outDir);
  mkdirSync(paths.workDir);
  return { ...paths, root, remove: () => rmSync(root, { recursive: true, force: true }) };
}
