// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { releaseFor, retry, verifyChecksum } from './gitleaks.ts';

test('picks the release of the current platform', () => {
  expect(releaseFor('linux', 'x64').asset).toBe('gitleaks_8.30.1_linux_x64.tar.gz');
  expect(releaseFor('win32', 'arm64').asset).toBe('gitleaks_8.30.1_windows_arm64.zip');
  expect(() => releaseFor('aix', 'ppc64')).toThrow(/aix ppc64/);
});

test('rejects a download with another checksum', () => {
  const content = new TextEncoder().encode('release');
  const sha256 = createHash('sha256').update(content).digest('hex');
  expect(() => verifyChecksum(content, sha256)).not.toThrow();
  expect(() => verifyChecksum(new TextEncoder().encode('tampered'), sha256)).toThrow(/mismatch/);
});

test('retries a failing download, but not forever', async () => {
  let calls = 0;
  const failUntil = (success: number) => () => {
    calls += 1;
    return calls < success ? Promise.reject(new Error('timeout')) : Promise.resolve('ok');
  };
  await expect(retry(failUntil(3), { delayMs: 0 })).resolves.toBe('ok');
  calls = 0;
  await expect(retry(failUntil(99), { attempts: 3, delayMs: 0 })).rejects.toThrow('timeout');
  expect(calls).toBe(3);
});
