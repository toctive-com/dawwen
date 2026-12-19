// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { parseDeepLink } from './index.js';

const WORKSPACE = '01900000-0000-7000-9000-000000000011';

test('reads the links of the app', () => {
  expect(parseDeepLink('dawwen://capture/text')).toEqual({ path: 'capture/text', params: {} });
  const voice = `dawwen://capture/voice?autostart=1&source=widget&workspace=${WORKSPACE}&sig=aB-_9`;
  expect(parseDeepLink(voice)).toEqual({
    path: 'capture/voice',
    params: { autostartRequested: true, source: 'widget', workspace: WORKSPACE, sig: 'aB-_9' },
  });
  expect(parseDeepLink('dawwen://auth/callback?code=a%2Fb%3D&state=s=1')).toEqual({
    path: 'auth/callback',
    params: { code: 'a/b=', state: 's=1' },
  });
  expect(parseDeepLink('dawwen://oauth/calendar?error=access_denied&state=s')).toEqual({
    path: 'oauth/calendar',
    params: { error: 'access_denied', state: 's' },
  });
});

test('drops unknown parameters, and wrong ones of a capture', () => {
  const link = 'dawwen://capture/text?text=hello&autostart=yes&workspace=1&source=A%20B&sig=%3C';
  expect(parseDeepLink(link)).toEqual({ path: 'capture/text', params: {} });
});

test.each([
  'https://dawwen.toctive.com/capture/text',
  'dawwen://settings',
  'dawwen://capture/text/',
  'dawwen://capture/text#a',
  'dawwen://capture/../auth/callback?code=a&state=b',
  'dawwen://constructor',
  'DAWWEN://capture/text',
  ' dawwen://capture/text',
  'dawwen://auth/callback?code=a',
  'dawwen://auth/callback?code=&state=b',
  'dawwen://auth/callback?code=a&state=b&state=c',
  'dawwen://auth/callback?error=%3Cscript%3E&state=b',
  'dawwen://auth/callback?code=%E0%A4%A&state=b',
  'dawwen://auth/callback?code=a%00&state=b',
  'dawwen://auth/callback?code=a&state=b&st%61te=c',
  `dawwen://capture/text?source=${'a'.repeat(5000)}`,
])('refuses %s', (link) => {
  expect(parseDeepLink(link)).toBeNull();
});
