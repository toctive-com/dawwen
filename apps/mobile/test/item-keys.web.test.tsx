// SPDX-License-Identifier: AGPL-3.0-only
// The browser's half of the item screen and the item rows (E4 F4.2 Behavior 7, T4.2-08): a right click or the
// context-menu key opens a row's menu, and the keys of the open screen set the priority, open the status and tag menus
// and close it. Jest runs as a phone, so the platform is the web's here, and the page's keys come from a fake document.
import { setPriority } from '@dawwen/core';
import { DirectionProvider, ToastProvider } from '@dawwen/ui';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { type HostInstance, Platform, View } from 'react-native';
import { I18nProvider } from '../src/i18n';
import { ItemDetailContent } from '../src/items/item-detail';
import { listenForItemKeys } from '../src/items/item-keys';
import { ItemRow } from '../src/items/item-row';
import { backAlongPath } from '../src/shell/screen';
import { AppThemeProvider } from '../src/theme';
import { createFakeClient, SyncProvider } from './sync-client';

jest.mock('@tauri-apps/api/core', () => ({ isTauri: jest.fn(() => false) }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }));
jest.mock('../src/shell/screen', () => ({
  ...jest.requireActual<object>('../src/shell/screen'),
  backAlongPath: jest.fn(),
}));

const TASK = 'i-task';
const ROW = {
  id: TASK,
  workspace_id: 'w',
  type: 'task',
  title: 'Call the supplier',
  status: 'todo',
};

const listeners = new Set<(event: KeyboardEvent) => void>();
let isMenuOpen = false;

/** A key on the page, as the browser sends it; returns whether the page took it. */
function press(code: string): boolean {
  let isTaken = false;
  const event = {
    code,
    key: '',
    keyCode: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    isComposing: false,
    defaultPrevented: false,
    target: null,
    getModifierState: () => false,
    preventDefault: () => {
      isTaken = true;
    },
  };
  for (const listener of listeners) listener(event as unknown as KeyboardEvent);
  return isTaken;
}

let fake: ReturnType<typeof createFakeClient>;
let measure: jest.SpyInstance;

function app(children: React.ReactNode) {
  return (
    <AppThemeProvider>
      <I18nProvider>
        <DirectionProvider direction="ltr">
          <ToastProvider closeLabel="Close" route="/">
            <SyncProvider client={fake.client}>{children}</SyncProvider>
          </ToastProvider>
        </DirectionProvider>
      </I18nProvider>
    </AppThemeProvider>
  );
}

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'web');
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  measure = jest
    .spyOn(View.prototype as Pick<HostInstance, 'measureInWindow'>, 'measureInWindow')
    .mockImplementation((answer) => {
      answer(10, 20, 300, 56);
    });
  isMenuOpen = false;
  Object.defineProperty(globalThis, 'document', {
    value: {
      addEventListener: (_: string, listener: (event: KeyboardEvent) => void) =>
        listeners.add(listener),
      removeEventListener: (_: string, listener: (event: KeyboardEvent) => void) =>
        listeners.delete(listener),
      querySelector: () => (isMenuOpen ? {} : null),
    },
    configurable: true,
  });
  fake = createFakeClient({
    connected: true,
    tables: {
      items: [
        {
          ...ROW,
          project_id: null,
          parent_item_id: null,
          priority: null,
          completed_at: null,
          deleted_at: null,
        },
      ],
      tags: [{ id: 't1', name: 'suppliers', workspace_id: null }],
    },
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  Reflect.deleteProperty(globalThis, 'document');
  listeners.clear();
});

describe('a row', () => {
  test('[F4.2] a right click opens its menu where the pointer is', async () => {
    await render(app(<ItemRow values={{ item: { ...ROW, type: 'task', status: 'todo' } }} />));
    const preventDefault = jest.fn();
    await fireEvent(screen.getByRole('button', { name: /Call the supplier/ }), 'contextMenu', {
      preventDefault,
      nativeEvent: { pageX: 120, pageY: 240 },
    });
    expect(preventDefault).toHaveBeenCalled();
    const menu = screen.getByTestId('item-row-menu');
    expect(within(menu).getByRole('menuitem', { name: 'Open' })).toBeOnTheScreen();
    expect(within(menu).getByRole('menuitem', { name: 'Complete' })).toBeOnTheScreen();
  });

  test('the context-menu key (no pointer) opens it at the row', async () => {
    await render(app(<ItemRow values={{ item: { ...ROW, type: 'task', status: 'todo' } }} />));
    await fireEvent(screen.getByRole('button', { name: /Call the supplier/ }), 'contextMenu', {
      preventDefault: jest.fn(),
      nativeEvent: { pageX: 0, pageY: 0 },
    });
    expect(screen.getByTestId('item-row-menu')).toBeOnTheScreen();
    expect(measure).toHaveBeenCalled();
  });
});

describe('the keys of the open item', () => {
  test('[F4.2] 1 to 4 set the priority at once', async () => {
    await render(app(<ItemDetailContent itemId={TASK} />));
    expect(await act(() => press('Digit1'))).toBe(true);
    expect(fake.client.write).toHaveBeenLastCalledWith(setPriority, { id: TASK, priority: 1 });
  });

  test('s opens the status menu and t the tags, through their chips', async () => {
    await render(app(<ItemDetailContent itemId={TASK} />));
    await act(() => press('KeyS'));
    expect(screen.getByTestId('menu-status')).toBeOnTheScreen();
    expect(screen.getByRole('menuitemradio', { name: 'In progress' })).toBeOnTheScreen();
    await act(() => press('KeyT'));
    expect(screen.getByTestId('menu-tags')).toBeOnTheScreen();
    expect(screen.getByRole('menuitemcheckbox', { name: 'suppliers' })).toBeOnTheScreen();
  });

  test('Esc closes the item, but only a menu while one is open', async () => {
    await render(app(<ItemDetailContent itemId={TASK} />));
    isMenuOpen = true;
    expect(await act(() => press('Escape'))).toBe(false);
    expect(backAlongPath).not.toHaveBeenCalled();
    isMenuOpen = false;
    expect(await act(() => press('Escape'))).toBe(true);
    expect(backAlongPath).toHaveBeenCalled();
  });

  test('a deleted item takes no key but Esc, and leaves the others to the browser', async () => {
    fake = createFakeClient({
      connected: true,
      tables: {
        items: [
          {
            ...ROW,
            project_id: null,
            parent_item_id: null,
            priority: null,
            completed_at: null,
            deleted_at: '2026-12-30T00:00:00Z',
          },
        ],
      },
    });
    await render(app(<ItemDetailContent itemId={TASK} />));
    expect(await act(() => press('Digit2'))).toBe(false);
    expect(fake.client.write).not.toHaveBeenCalled();
  });

  test('the listener stops when the screen goes', async () => {
    const { unmount } = await render(app(<ItemDetailContent itemId={TASK} />));
    expect(listeners.size).toBe(1);
    await act(async () => {
      await unmount();
    });
    expect(listeners.size).toBe(0);
  });

  test('only the item on top listens: the one under it (its child open above) does not', async () => {
    const { rerender } = await render(
      app(
        <>
          <ItemDetailContent itemId={TASK} hasKeys={false} />
          <ItemDetailContent itemId={TASK} />
        </>,
      ),
    );
    expect(listeners.size).toBe(1);
    await act(async () => {
      await rerender(app(<ItemDetailContent itemId={TASK} hasKeys={false} />));
    });
    expect(listeners.size).toBe(0);
  });

  test('the sheet and the overlay of the item do not count as a window above it', () => {
    let asked = '';
    Object.defineProperty(globalThis, 'document', {
      value: {
        addEventListener: (_: string, listener: (event: KeyboardEvent) => void) =>
          listeners.add(listener),
        removeEventListener: (_: string, listener: (event: KeyboardEvent) => void) =>
          listeners.delete(listener),
        querySelector: (selector: string) => {
          asked = selector;
          return null;
        },
      },
      configurable: true,
    });
    const onAction = jest.fn(() => true);
    const stop = listenForItemKeys({ place: 'web', onAction });
    for (const listener of listeners) {
      listener({
        code: 'Digit1',
        key: '1',
        keyCode: 0,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        isComposing: false,
        defaultPrevented: false,
        target: null,
        getModifierState: () => false,
        preventDefault: jest.fn(),
      } as unknown as KeyboardEvent);
    }
    expect(asked).toBe('[aria-modal="true"]:not([data-item-container])');
    expect(onAction).toHaveBeenCalledWith({ kind: 'priority', priority: 1 });
    stop();
  });
});
