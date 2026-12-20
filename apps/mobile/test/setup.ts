// SPDX-License-Identifier: AGPL-3.0-only
import 'react-native-gesture-handler/jestSetup';

// It measures itself with native code, and nothing can be swiped here. packages/ui/test checks what a swipe does.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  __esModule: true,
  SwipeDirection: { LEFT: 'left', RIGHT: 'right' },
  default: ({ children }: { children: unknown }) => children,
}));
