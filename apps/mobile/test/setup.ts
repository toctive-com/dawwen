// SPDX-License-Identifier: AGPL-3.0-only
import 'react-native-gesture-handler/jestSetup';

// It measures itself with native code, and nothing can be swiped here. packages/ui/test checks what a swipe does.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  __esModule: true,
  SwipeDirection: { LEFT: 'left', RIGHT: 'right' },
  default: ({ children }: { children: unknown }) => children,
}));

jest.mock('expo-secure-store', () => jest.requireActual<object>('./secure-store'));
jest.mock('expo-file-system', () => jest.requireActual<object>('./file-system'));
jest.mock('expo-audio', () => jest.requireActual<object>('./audio'));

// No test reaches a server: a refresh finds the device offline and keeps the session.
globalThis.fetch = () => Promise.reject(new TypeError('Network request failed'));
jest.mock('expo-local-authentication', () => jest.requireActual<object>('./local-authentication'));
