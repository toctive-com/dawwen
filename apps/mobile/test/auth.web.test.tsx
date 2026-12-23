// SPDX-License-Identifier: AGPL-3.0-only
// The browser's half of sign-in. The other tests run the half for phones.
import { renderHook } from '@testing-library/react-native';
import { router, useRootNavigationState } from 'expo-router';
import { deviceOf } from '../src/auth/device.ts';
import { forgetLinkToken, useLinkToken } from '../src/auth/link-token.ts';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn() },
  useRootNavigationState: jest.fn(() => ({ key: 'root' })),
}));

const TOKEN = 'k'.repeat(43);

function visit(href: string) {
  const url = new URL(href);
  Object.defineProperty(globalThis, 'location', {
    value: { href, hash: url.hash, pathname: url.pathname },
    configurable: true,
  });
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'location');
  forgetLinkToken();
  jest.mocked(router.replace).mockClear();
});

test('a browser signs in as the web', () => {
  expect(deviceOf('ar')).toMatchObject({ platform: 'web', form_factor: 'web', locale: 'ar' });
});

test('[F0.4-AC12] the token leaves the address once the router is ready, and the next page still has it', async () => {
  jest.mocked(useRootNavigationState).mockReturnValueOnce(undefined as never);
  visit(`https://dawwen.example.com/auth/verify#t=${TOKEN}`);
  const first = await renderHook(() => useLinkToken());
  expect(first.result.current).toBe(TOKEN);
  await first.rerender({});
  expect(router.replace).toHaveBeenCalledWith('/auth/verify');

  // The page that replaced it, at the address without the token.
  visit('https://dawwen.example.com/auth/verify');
  const second = await renderHook(() => useLinkToken());
  expect(second.result.current).toBe(TOKEN);
  expect(router.replace).toHaveBeenCalledTimes(1);

  forgetLinkToken();
  const third = await renderHook(() => useLinkToken());
  expect(third.result.current).toBeNull();
});
