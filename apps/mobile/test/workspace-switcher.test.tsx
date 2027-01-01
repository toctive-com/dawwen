// SPDX-License-Identifier: AGPL-3.0-only
// The switcher of the header (F4.1 Behavior 5, T4.1-06) on a phone, in Arabic and English: the sheet, the portfolio
// pinned first, the search from eight workspaces on, and the keys of web and desktop. The popover and the keys in a
// browser run in e2e/workspace-switcher.spec.ts.
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { PORTFOLIO_SCOPE } from '@dawwen/core';
import type { PressedKey } from '@dawwen/ui';
import { startSync } from '../src/sync/start';
import {
  digitOf,
  isMacKeyboard,
  keysLabel,
  keysOfThisKeyboard,
  listenForSwitchKeys,
  scopeOfDigit,
  SWITCH_KEYS,
} from '../src/workspaces/switch-keys';
import { filterWorkspaces, SEARCH_FROM } from '../src/workspaces/switcher-panel';
import { SWITCHER_QUERY } from '../src/workspaces/scope-switcher';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
const WORDS = {
  'ar-EG': {
    portfolio: 'كل الشركات',
    title: 'تغيير الشركة',
    search: 'البحث في الشركات',
    manage: 'إدارة الشركات',
    close: 'اقفل',
    failed: 'التغيير ما اتحفظش، والشركة زي ما هي.',
  },
  'en-US': {
    portfolio: 'All businesses',
    title: 'Switch business',
    search: 'Search businesses',
    manage: 'Manage businesses',
    close: 'Close',
    failed: 'The switch was not saved. The business is the same as before.',
  },
} as const;
const LANGUAGES = Object.keys(WORDS) as Language[];

/** A row of the fake: `useQuery` hands out plain records. */
interface Workspace extends Record<string, unknown> {
  id: string;
  name: string;
  name_alt: string | null;
  kind: string;
  color: string | null;
  icon: string | null;
}
const workspace = (id: string, name: string, name_alt: string | null = null): Workspace => ({
  id,
  name,
  name_alt,
  kind: 'business',
  color: 'orange',
  icon: 'utensils',
});
/** In the order of `sort_key`, as the query gives them. */
const THREE = [
  { ...workspace('w0', 'شخصي', 'Personal'), kind: 'personal', color: null, icon: null },
  workspace('w1', 'المطعم', 'Zayed Kitchen'),
  workspace('w2', 'Example Studio'),
];
const EIGHT = [
  ...THREE,
  ...['المصنع', 'الورشة', 'المخزن', 'الصيدلية', 'المكتب'].map((name, n) =>
    workspace(`w${n + 3}`, name),
  ),
];

let fake: ReturnType<typeof createFakeClient>;

async function open(language: Language, state: Partial<FakeState> = {}) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  fake = createFakeClient(state);
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl: '/today' });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
}

const header = () => screen.getByTestId('shell-header');
const storedScope = () =>
  fake.client.state.tables['local_kv']?.find((row) => row['id'] === 'active_scope')?.['value'];
const openSwitcher = async (name: string) => {
  await fireEvent.press(within(header()).getByRole('button', { name }));
  return screen.findByTestId('switcher');
};
const choiceNames = (switcher: ReturnType<typeof screen.getByTestId>) =>
  within(switcher)
    .getAllByRole('radio')
    .map((radio) => radio.props.accessibilityLabel as string);

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
});

describe.each(LANGUAGES)('in %s', (language) => {
  const words = WORDS[language];

  test('[F4.1-AC7] the chip opens a sheet with All businesses pinned first, then the workspaces in their order', async () => {
    await open(language, { tables: { workspaces: THREE } });
    const switcher = await openSwitcher(words.portfolio);
    expect(screen.getByRole('heading', { name: words.title })).toBeOnTheScreen();
    expect(choiceNames(switcher)).toEqual([words.portfolio, 'شخصي', 'المطعم', 'Example Studio']);
    expect(within(switcher).getByRole('radio', { name: words.portfolio })).toBeChecked();
    // Fewer than eight: no search field. A phone has no keys to show.
    expect(within(switcher).queryByTestId('switcher-search')).toBeNull();
    expect(within(switcher).queryByText(/Ctrl|⌘/)).toBeNull();
  });

  test('choosing a workspace stores it, closes the sheet and the chip names it; All businesses goes back', async () => {
    await open(language, { tables: { workspaces: THREE } });
    let switcher = await openSwitcher(words.portfolio);
    await fireEvent.press(within(switcher).getByRole('radio', { name: 'المطعم' }));
    expect(JSON.parse(String(storedScope()))).toEqual({ kind: 'workspace', id: 'w1' });
    await waitFor(() => expect(screen.queryByTestId('switcher')).toBeNull());
    expect(within(header()).getByRole('button', { name: 'المطعم' })).toBeOnTheScreen();

    switcher = await openSwitcher('المطعم');
    expect(within(switcher).getByRole('radio', { name: 'المطعم' })).toBeChecked();
    await fireEvent.press(within(switcher).getByRole('radio', { name: words.portfolio }));
    expect(JSON.parse(String(storedScope()))).toEqual(PORTFOLIO_SCOPE);
    expect(
      await within(header()).findByRole('button', { name: words.portfolio }),
    ).toBeOnTheScreen();
  });

  test('from eight workspaces a search field folds Arabic and finds the other name too', async () => {
    await open(language, { tables: { workspaces: EIGHT } });
    const switcher = await openSwitcher(words.portfolio);
    const field = within(switcher).getByLabelText(words.search);
    await fireEvent.changeText(field, 'المطعّم');
    expect(choiceNames(switcher)).toEqual([words.portfolio, 'المطعم']);
    await fireEvent.changeText(field, 'zayed');
    expect(choiceNames(switcher)).toEqual([words.portfolio, 'المطعم']);
    await fireEvent.changeText(field, 'nothing like it');
    // All businesses stays, and the list says that no business has the name.
    expect(choiceNames(switcher)).toEqual([words.portfolio]);
    expect(within(switcher).getByText(/nothing like it/)).toBeOnTheScreen();
  });

  test('Manage businesses opens the workspaces tab, and ✕ closes the sheet', async () => {
    await open(language, { tables: { workspaces: THREE } });
    await openSwitcher(words.portfolio);
    await fireEvent.press(screen.getByRole('button', { name: words.close }));
    await waitFor(() => expect(screen.queryByTestId('switcher')).toBeNull());

    const switcher = await openSwitcher(words.portfolio);
    await fireEvent.press(within(switcher).getByRole('button', { name: words.manage }));
    expect(screen).toHavePathname('/w');
  });
});

test('the chip of a workspace says that it opens the switcher, and whether it is open', async () => {
  await open('en-US', {
    tables: {
      workspaces: THREE,
      local_kv: [{ id: 'active_scope', value: JSON.stringify({ kind: 'workspace', id: 'w2' }) }],
    },
  });
  const chip = within(header()).getByRole('button', { name: 'Example Studio' });
  expect(chip).toBeCollapsed();
  await fireEvent.press(chip);
  await screen.findByTestId('switcher');
  expect(within(header()).getByRole('button', { name: 'Example Studio' })).toBeExpanded();
});

test.each(LANGUAGES)(
  'a switch that cannot be stored says so and keeps the scope (%s)',
  async (language) => {
    await open(language, { tables: { workspaces: THREE }, scopeFails: true });
    const switcher = await openSwitcher(WORDS[language].portfolio);
    await fireEvent.press(within(switcher).getByRole('radio', { name: 'المطعم' }));
    expect(await screen.findByText(WORDS[language].failed)).toBeOnTheScreen();
    expect(storedScope()).toBeUndefined();
    expect(
      within(header()).getByRole('button', { name: WORDS[language].portfolio }),
    ).toBeOnTheScreen();
  },
);

test('the switcher reads the live workspaces in the order of the user, with the other name', () => {
  expect(SWITCHER_QUERY).toContain('name_alt');
  expect(SWITCHER_QUERY).toContain('deleted_at IS NULL AND archived_at IS NULL');
  expect(SWITCHER_QUERY).toMatch(/ORDER BY sort_key, id$/);
});

describe('search', () => {
  test(`starts at ${SEARCH_FROM} workspaces, that is more than seven`, () => {
    expect(SEARCH_FROM).toBe(8);
  });

  test.each([
    ['المطعّم ', ['المطعم']],
    ['مطعم', ['المطعم']],
    ['ZAYED', ['المطعم']],
    ['studio', ['Example Studio']],
    ['', ['شخصي', 'المطعم', 'Example Studio']],
    ['   ', ['شخصي', 'المطعم', 'Example Studio']],
    ['المصنع', []],
  ])('«%s» finds %j', (query, names) => {
    expect(filterWorkspaces(THREE, query).map((row) => row.name)).toEqual(names);
  });
});

describe('the keys of web and desktop', () => {
  const key = (code: string, more: Partial<PressedKey> = {}): PressedKey => ({
    code,
    key: code.replace('Digit', ''),
    keyCode: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    isComposing: false,
    defaultPrevented: false,
    target: null,
    getModifierState: () => false,
    ...more,
  });
  const web = { place: 'web', isMac: false } as const;
  const mac = { place: 'desktop', isMac: true } as const;

  test('are Mod+0…9 on web and desktop, each once', () => {
    expect(SWITCH_KEYS.map(({ binding }) => binding.code)).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => `Digit${digit}`),
    );
    for (const { binding } of SWITCH_KEYS) {
      expect(binding).toMatchObject({ mod: true, on: ['web', 'desktop'] });
    }
  });

  test.each([
    ['Ctrl+1 elsewhere', key('Digit1', { ctrlKey: true }), web, 1],
    ['Cmd+0 on a Mac', key('Digit0', { metaKey: true }), mac, 0],
    ['the number block', key('Numpad3', { key: '3', ctrlKey: true }), web, 3],
    ['Ctrl+1 inside a field: Mod works while writing', key('Digit1', { ctrlKey: true }), web, 1],
    ['1 without Ctrl', key('Digit1'), web, undefined],
    ['Ctrl+Shift+1', key('Digit1', { ctrlKey: true, shiftKey: true }), web, undefined],
    ['Ctrl+1 on a Mac', key('Digit1', { ctrlKey: true }), mac, undefined],
    [
      'a key already taken',
      key('Digit1', { ctrlKey: true, defaultPrevented: true }),
      web,
      undefined,
    ],
    ['Ctrl+K', key('KeyK', { ctrlKey: true }), web, undefined],
  ] as const)('%s', (_, event, where, digit) => {
    expect(digitOf(event, where)).toBe(digit);
  });

  test('0 is the portfolio, 1…9 the workspaces in the order of the switcher, and no more', () => {
    const ids = ['w0', 'w1', 'w2'];
    expect(scopeOfDigit(0, ids)).toEqual(PORTFOLIO_SCOPE);
    expect(scopeOfDigit(1, ids)).toEqual({ kind: 'workspace', id: 'w0' });
    expect(scopeOfDigit(3, ids)).toEqual({ kind: 'workspace', id: 'w2' });
    expect(scopeOfDigit(4, ids)).toBeUndefined();
  });

  test('a Mac shows ⌘, the others Ctrl', () => {
    expect(
      ['MacIntel', 'macOS', 'iPad', 'Win32', 'Linux x86_64', 'Windows'].map(isMacKeyboard),
    ).toEqual([true, true, true, false, false, false]);
    expect([keysLabel(1, true), keysLabel(0, false)]).toEqual(['⌘1', 'Ctrl+0']);
  });

  test('the list gets the text of each place on this keyboard, and none past 9', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      value: { platform: 'MacIntel' },
      configurable: true,
    });
    try {
      const keysOf = keysOfThisKeyboard();
      expect([0, 9, 10, 1.5].map(keysOf)).toEqual(['⌘0', '⌘9', undefined, undefined]);
    } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  });

  test('the page listener hears the keys first, switches, takes the key, leaves keys without a workspace and stops', () => {
    const listeners = new Set<(event: KeyboardEvent) => void>();
    const options: unknown[] = [];
    const document = {
      addEventListener: (_: string, listener: (event: KeyboardEvent) => void, how: unknown) => {
        options.push(how);
        listeners.add(listener);
      },
      removeEventListener: (_: string, listener: (event: KeyboardEvent) => void, how: unknown) => {
        options.push(how);
        listeners.delete(listener);
      },
    };
    Object.defineProperty(globalThis, 'document', { value: document, configurable: true });
    const onSwitch = jest.fn();
    try {
      const stop = listenForSwitchKeys({
        place: 'web',
        workspaceIds: () => ['w0', 'w1'],
        onSwitch,
      });
      const press = (code: string) => {
        const event = { ...key(code, { ctrlKey: true }), preventDefault: jest.fn() };
        for (const listener of listeners) listener(event as unknown as KeyboardEvent);
        return event.preventDefault;
      };
      expect(press('Digit2')).toHaveBeenCalled();
      expect(onSwitch).toHaveBeenLastCalledWith({ kind: 'workspace', id: 'w1' });
      expect(press('Digit0')).toHaveBeenCalled();
      expect(onSwitch).toHaveBeenLastCalledWith(PORTFOLIO_SCOPE);
      // Nothing at the fifth place: the browser keeps its key.
      expect(press('Digit5')).not.toHaveBeenCalled();
      expect(onSwitch).toHaveBeenCalledTimes(2);
      stop();
      expect(listeners.size).toBe(0);
      // The capture phase, both ways: react-native-web stops the keys of a text field before they bubble to the page.
      expect(options).toEqual([{ capture: true }, { capture: true }]);
    } finally {
      Reflect.deleteProperty(globalThis, 'document');
    }
  });
});

afterAll(async () => {
  await act(() => Promise.resolve());
});
