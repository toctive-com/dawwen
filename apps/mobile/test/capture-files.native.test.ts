// SPDX-License-Identifier: AGPL-3.0-only
// The capture directory of a phone (src/capture/backend.native.ts) on expo-file-system in memory (file-system.ts):
// `documentDirectory/captures/`, the iOS backup and protection settings, and the store working on it.
import { createHash } from 'node:crypto';
import { requireOptionalNativeModule } from 'expo';
import { CAPTURE_DIRECTORY, openCaptureBackend } from '../src/capture/backend.native';
import { captureFiles } from '../src/capture/files';
import { protectCaptureDirectory } from '../src/capture/protection';
import { CaptureFileStore } from '../src/capture/store';
import { DOCUMENT_URI, directories, files } from './file-system';

jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }));

const ID = '0190a5b2-7c3d-7e4f-8a1b-2c3d4e5f6a7b';
const protectDirectory = jest.fn();
const native = jest.mocked(requireOptionalNativeModule);

beforeEach(() => {
  files.clear();
  directories.clear();
  protectDirectory.mockReset();
  native.mockReset().mockReturnValue({ protectDirectory });
});

test('the capture directory is documentDirectory/captures, created once, kept apart from other files', async () => {
  files.set('dawwen-unsent-device-locale-d', 'ar');
  const backend = await openCaptureBackend();
  expect(CAPTURE_DIRECTORY).toBe('captures');
  expect(directories).toEqual(new Set(['captures/']));
  await backend.append('a', new Uint8Array([1]));
  expect(files.has('captures/a')).toBe(true);
  expect(await backend.list()).toEqual(['a']);
  await openCaptureBackend();
  expect(directories).toEqual(new Set(['captures/']));
});

test('every start excludes the directory from backups and sets its iOS protection class', async () => {
  await openCaptureBackend();
  await openCaptureBackend();
  expect(native).toHaveBeenCalledWith('DawwenCaptureStorage');
  expect(protectDirectory).toHaveBeenCalledTimes(2);
  expect(protectDirectory).toHaveBeenCalledWith(`${DOCUMENT_URI}captures/`);
});

test('without the native module (Android, tests, Expo Go) there is nothing to set', () => {
  native.mockReturnValue(null);
  expect(protectCaptureDirectory(`${DOCUMENT_URI}captures/`)).toBe(false);
});

test('a failure to set them never stops captures from being saved', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  protectDirectory.mockImplementation(() => {
    throw new Error('locked');
  });
  const store = new CaptureFileStore(await openCaptureBackend());
  await (await store.startAudio(ID, 'audio/mp4')).finish();
  expect(files.has(`captures/${ID}.m4a`)).toBe(true);
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});

test('the file operations of the phone', async () => {
  const backend = await openCaptureBackend();
  expect(await backend.size('x')).toBeNull();
  expect(await backend.readText('x')).toBeNull();
  await backend.append('x', new Uint8Array(0));
  expect(await backend.size('x')).toBe(0);
  await backend.append('x', new Uint8Array([1, 2, 3]));
  await backend.append('x', new Uint8Array([4, 5]));
  expect(await backend.read('x', 1, 3)).toEqual(new Uint8Array([2, 3, 4]));
  expect(await backend.read('x', 4, 10)).toEqual(new Uint8Array([5]));
  await backend.writeText('t', 'أول');
  await backend.writeText('t', 'ثاني');
  expect(await backend.readText('t')).toBe('ثاني');
  await backend.writeText('u', 'new');
  await backend.move('u', 't');
  expect(await backend.readText('t')).toBe('new');
  await backend.move('x', 'y');
  expect((await backend.list()).sort()).toEqual(['t', 'y']);
  await backend.remove('y');
  await backend.remove('y');
  expect(await backend.list()).toEqual(['t']);
});

test('a recording is stored, recovered after a kill, and read back on the phone', async () => {
  const store = new CaptureFileStore(await openCaptureBackend());
  const audio = Uint8Array.from({ length: 5000 }, (_, i) => i & 0xff);
  const writer = await store.startAudio(ID, 'audio/mp4');
  await writer.append(audio.subarray(0, 2000));
  await writer.append(audio.subarray(2000));
  expect(files.has(`captures/${ID}.m4a.part`)).toBe(true);
  // Killed before finish: the next start recovers it.
  const recovered = await new CaptureFileStore(await openCaptureBackend()).recoverPartial(ID);
  expect(recovered.sha256).toBe(createHash('sha256').update(audio).digest('hex'));
  expect([...files.keys()]).toEqual([`captures/${ID}.m4a`]);
  expect(await store.readAudio(ID, 4990, 100)).toEqual(audio.slice(4990));
});

test('the app opens one store, and tries again after a failure to open it', async () => {
  const opened = jest.fn<Promise<unknown>, []>();
  opened.mockRejectedValueOnce(new Error('no space')).mockImplementation(openCaptureBackend);
  await jest.isolateModulesAsync(async () => {
    jest.doMock('../src/capture/backend', () => ({ openCaptureBackend: opened }));
    const { captureFiles: fresh } = await import('../src/capture/files');
    await expect(fresh()).rejects.toThrow('no space');
    const store = await fresh();
    expect(await store.list()).toEqual([]);
    expect(await fresh()).toBe(store);
    expect(opened).toHaveBeenCalledTimes(2);
  });
});

test('the app store lies in the capture directory', async () => {
  const store = await captureFiles();
  await store.writeSidecar({
    id: ID,
    source: 'app_voice',
    kind: 'audio',
    workspace_hint_id: null,
    recorded_at: '2026-12-29T06:00:00Z',
    duration_ms: null,
    audio_mime: 'audio/mp4',
    has_external: false,
    part_roles: ['self'],
  });
  expect(files.has(`captures/${ID}.json`)).toBe(true);
});
