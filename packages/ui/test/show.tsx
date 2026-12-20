// SPDX-License-Identifier: AGPL-3.0-only
import type { Direction } from '@dawwen/i18n';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { DirectionProvider, ThemeProvider } from '../src/index.js';

/** Shows something as the app does, in Arabic unless a test asks for English. */
export function show(children: ReactNode, direction: Direction = 'rtl') {
  const inApp = (content: ReactNode, side = direction) => (
    <ThemeProvider choice="light" isSystemDark={false} hasMoreContrast={false}>
      <DirectionProvider direction={side}>{content}</DirectionProvider>
    </ThemeProvider>
  );
  const { rerender, ...rest } = render(inApp(children));
  return {
    ...rest,
    update: (next: ReactNode) => {
      rerender(inApp(next));
    },
    /** Changes the direction while it is visible. */
    turn: (side: Direction) => {
      rerender(inApp(children, side));
    },
  };
}
