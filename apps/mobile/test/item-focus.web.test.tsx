// SPDX-License-Identifier: AGPL-3.0-only
// The keyboard focus of the item screen in a browser (E4 F4.2 Behavior 8, 06-quality): the sheet and the overlay keep Tab
// inside them, the side panel does not, and the focus goes back to what opened the screen when it closes. The trap itself
// is tested on a real page in packages/ui (focus-trap.test.ts); here the screen hands it the right elements. Jest runs as
// a phone, so the platform is the web's here, and the elements of the page are fakes on the host views.
import { DirectionProvider, Text } from '@dawwen/ui';
import { act, render } from '@testing-library/react-native';
import { type ComponentRef, useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider } from '../src/i18n';
import { ItemContainer } from '../src/items/item-container';
import { AppThemeProvider } from '../src/theme';

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }));

/** The row that opened the screen, the page, and the dialog that the title of the container finds above it. */
const ROW = { isConnected: true, focus: jest.fn() };
const PAGE = {
  activeElement: ROW,
  body: {},
  addEventListener: jest.fn(),
  removeEventListener: jest.fn(),
};
const DIALOG = { ownerDocument: PAGE };
/** The kinds of events the page listens to for the trap, and those it stopped listening to. */
const listening = () => PAGE.addEventListener.mock.calls.map(([type]) => type as string);
const stopped = () => PAGE.removeEventListener.mock.calls.map(([type]) => type as string);

/** The prototype of the host views in Jest, to give them what an element of a page has. */
async function hostViewPrototype(): Promise<object> {
  let host: object | null = null;
  function Probe() {
    const ref = useRef<ComponentRef<typeof View>>(null);
    useEffect(() => {
      host = ref.current;
    });
    return <View ref={ref} />;
  }
  const { unmount } = await render(<Probe />);
  await unmount();
  return Object.getPrototypeOf(host) as object;
}

let prototype: object;
beforeAll(async () => {
  prototype = await hostViewPrototype();
});
beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'web');
  Object.defineProperty(prototype, 'ownerDocument', { value: PAGE, configurable: true });
  Object.defineProperty(prototype, 'closest', {
    value: (selector: string) => (selector === '[role="dialog"]' ? DIALOG : null),
    configurable: true,
  });
});
afterEach(() => {
  Reflect.deleteProperty(prototype, 'ownerDocument');
  Reflect.deleteProperty(prototype, 'closest');
  jest.clearAllMocks();
});

const screenOf = (kind: 'sheet' | 'overlay' | 'panel') => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 800, height: 600 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}
  >
    <AppThemeProvider>
      <I18nProvider>
        <DirectionProvider direction="ltr">
          <ItemContainer kind={kind} title="Details" onClose={jest.fn()}>
            <Text>Call the supplier</Text>
          </ItemContainer>
        </DirectionProvider>
      </I18nProvider>
    </AppThemeProvider>
  </SafeAreaProvider>
);

test.each(['sheet', 'overlay'] as const)(
  'the %s keeps Tab inside it, and gives the focus back to the row when it closes',
  async (kind) => {
    const { unmount } = await render(screenOf(kind));
    expect(listening()).toEqual(['keydown', 'focusin']);
    expect(ROW.focus).not.toHaveBeenCalled();
    await act(async () => {
      await unmount();
    });
    expect(stopped()).toEqual(['keydown', 'focusin']);
    expect(ROW.focus).toHaveBeenCalledTimes(1);
  },
);

test('the side panel leaves the page beside it reachable, and traps only while the window is narrower', async () => {
  const { rerender, unmount } = await render(screenOf('panel'));
  expect(listening()).toEqual([]);
  await act(async () => {
    await rerender(screenOf('overlay'));
  });
  expect(listening()).toEqual(['keydown', 'focusin']);
  await act(async () => {
    await rerender(screenOf('panel'));
  });
  expect(stopped()).toEqual(['keydown', 'focusin']);
  // The screen is still open: the focus stays where it is.
  expect(ROW.focus).not.toHaveBeenCalled();
  await act(async () => {
    await unmount();
  });
  expect(ROW.focus).toHaveBeenCalledTimes(1);
});
