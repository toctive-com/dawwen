// SPDX-License-Identifier: AGPL-3.0-only
// `devices.locale` reaches the server even when the first attempts fail (T0.3-04).
import { DeviceLanguage } from '../src/sync/device-language';

const DEVICE = '01890000-0000-7000-8000-000000000001';
const stored = new Map<string, string>();

beforeAll(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
  });
});
beforeEach(() => {
  stored.clear();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

const flush = () => jest.advanceTimersByTimeAsync(0);

test('[T0.3-04] a language the server refused is sent again after a growing pause', async () => {
  const setLocale = jest
    .fn<Promise<void>, ['ar' | 'en']>()
    .mockRejectedValueOnce(new Error('503'))
    .mockRejectedValueOnce(new Error('503'))
    .mockResolvedValue(undefined);
  const language = new DeviceLanguage(DEVICE, setLocale);
  language.send('en');
  await flush();
  expect(setLocale).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(5_000);
  expect(setLocale).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(5_000);
  expect(setLocale).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(5_000);
  expect(setLocale).toHaveBeenCalledTimes(3);
  // Confirmed: nothing more.
  await jest.advanceTimersByTimeAsync(600_000);
  expect(setLocale).toHaveBeenCalledTimes(3);
  expect(stored.size).toBe(0);
});

test('[T0.3-04] a language not yet sent survives a reload, and only for its device', async () => {
  const offline = jest.fn<Promise<void>, ['ar' | 'en']>().mockRejectedValue(new Error('offline'));
  const before = new DeviceLanguage(DEVICE, offline);
  before.send('ar');
  await flush();
  before.stop();

  const other = jest.fn<Promise<void>, ['ar' | 'en']>().mockResolvedValue(undefined);
  new DeviceLanguage('01890000-0000-7000-8000-000000000002', other).resume();
  expect(other).not.toHaveBeenCalled();

  const after = jest.fn<Promise<void>, ['ar' | 'en']>().mockResolvedValue(undefined);
  new DeviceLanguage(DEVICE, after).resume();
  await flush();
  expect(after).toHaveBeenCalledWith('ar');
  expect(stored.size).toBe(0);
});

test('[T0.3-04] a newer language replaces one not yet sent, and a stopped sender stays quiet', async () => {
  const setLocale = jest
    .fn<Promise<void>, ['ar' | 'en']>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(undefined);
  const language = new DeviceLanguage(DEVICE, setLocale);
  language.send('ar');
  await flush();
  language.send('en');
  await flush();
  await jest.advanceTimersByTimeAsync(600_000);
  expect(setLocale.mock.calls).toEqual([['ar'], ['en']]);

  setLocale.mockRejectedValue(new Error('offline'));
  language.send('ar');
  await flush();
  language.stop();
  await jest.advanceTimersByTimeAsync(600_000);
  expect(setLocale).toHaveBeenCalledTimes(3);
});
