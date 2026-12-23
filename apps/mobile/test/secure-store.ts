// SPDX-License-Identifier: AGPL-3.0-only
// expo-secure-store in memory. Each test file starts signed in, so screens behind the sign-in can be rendered.
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY';

export const SIGNED_IN = {
  userId: '00000000-0000-4000-8000-000000000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
  deviceId: '00000000-0000-4000-8000-000000000003',
  refreshToken: 'r'.repeat(43),
};

export const items = new Map<string, string>([
  ['dawwen.session', JSON.stringify(SIGNED_IN)],
  ['dawwen.device', SIGNED_IN.deviceId],
]);

export const getItemAsync = jest.fn((key: string) => Promise.resolve(items.get(key) ?? null));
export const setItemAsync = jest.fn((key: string, value: string) => {
  items.set(key, value);
  return Promise.resolve();
});
export const deleteItemAsync = jest.fn((key: string) => {
  items.delete(key);
  return Promise.resolve();
});
