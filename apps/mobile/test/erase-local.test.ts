// SPDX-License-Identifier: AGPL-3.0-only
// The remote wipe (F0.4 "Revoke = remote wipe, and only then", T0.4-09): every registered part of the app deletes what it
// keeps of the user, and one that fails does not stop the others.
import { eraseLocalData, registerEraser } from '../src/auth/erase-local';
import { openCaptureBackend } from '../src/capture/backend.native';
import { unsentLocaleStore } from '../src/sync/unsent-locale.native';
import { directories, files } from './file-system';

jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn(() => undefined) }));

const WHO = { userId: 'u', tenantId: 't', deviceId: 'd' };

beforeEach(() => {
  files.clear();
  directories.clear();
});

test('[F0.4-AC6] deletes every capture file and the language waiting for upload, nothing else', async () => {
  const backend = await openCaptureBackend();
  await backend.append('0190a5b2-7c3d-7e4f-8a1b-2c3d4e5f6a7b.m4a', new Uint8Array([1, 2]));
  await backend.append('0190a5b2-7c3d-7e4f-8a1b-2c3d4e5f6a7c.webm.part', new Uint8Array([3]));
  await backend.writeText('0190a5b2-7c3d-7e4f-8a1b-2c3d4e5f6a7b.json', '{}');
  unsentLocaleStore('d').write('en');
  unsentLocaleStore('other-device').write('ar');

  expect(await eraseLocalData(WHO)).toEqual([]);

  expect(await backend.list()).toEqual([]);
  expect(unsentLocaleStore('d').read()).toBeNull();
  expect(unsentLocaleStore('other-device').read()).toBe('ar');
});

test('an eraser that fails does not stop the others, and is named', async () => {
  const later = jest.fn(() => Promise.resolve());
  const removeFailing = registerEraser('failing', () => Promise.reject(new Error('disk')));
  const removeLater = registerEraser('later', later);
  try {
    expect(await eraseLocalData(WHO)).toEqual(['failing']);
    expect(later).toHaveBeenCalledWith(WHO);
  } finally {
    removeFailing();
    removeLater();
  }
  expect(await eraseLocalData(WHO)).toEqual([]);
  expect(later).toHaveBeenCalledTimes(1);
});

test('a removal leaves an eraser registered later under the same name', async () => {
  const first = jest.fn(() => Promise.resolve());
  const second = jest.fn(() => Promise.resolve());
  const removeFirst = registerEraser('sync-database', first);
  const removeSecond = registerEraser('sync-database', second);
  removeFirst();
  await eraseLocalData(WHO);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalled();
  removeSecond();
});
