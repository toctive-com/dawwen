// SPDX-License-Identifier: AGPL-3.0-only
// What the item screen and the item rows decide (E4 F4.2 Behaviors 7 and 8, T4.2-08), on rows alone: the container of
// each window, the statuses a chip offers, the header checkbox, the tags that fit, the keys of web and desktop, the swipe
// that closes the sheet, and the link `dawwen://i/:itemId`. The screens are tested in item-detail.test.tsx.
import type { PressedKey } from '@dawwen/ui';
import { redirectSystemPath } from '../app/+native-intent';
import { listenForItemKeys } from '../src/items/item-keys';
import {
  appliedTags,
  checkboxOf,
  containerOf,
  factsOf,
  fittingTags,
  itemKeyActionOf,
  liveRowOf,
  PRIORITY_CHOICES,
  sheetClosesAfter,
  statusChoices,
  MISSING_GRACE_MS,
  missingItemState,
} from '../src/items/item-model';
import { canonicalPathOf, LINK_NOT_FOUND, webRedirectOf } from '../src/shell/links';

const ITEM = '01900000-0000-7000-8000-0000000000b1';

describe('the container', () => {
  test('[F4.2-AC7] a phone gets the sheet, a medium window the overlay, a wide one the side panel', () => {
    expect([containerOf('compact'), containerOf('medium'), containerOf('expanded')]).toEqual([
      'sheet',
      'overlay',
      'panel',
    ]);
  });

  test('a swipe down closes the sheet when it goes far or fast enough', () => {
    expect(sheetClosesAfter(121, 0)).toBe(true);
    expect(sheetClosesAfter(119, 0.2)).toBe(false);
    expect(sheetClosesAfter(30, 1.2)).toBe(true);
    // A flick that hardly moved is a tap.
    expect(sheetClosesAfter(10, 2)).toBe(false);
    expect(sheetClosesAfter(-200, -2)).toBe(false);
  });
});

describe('the facts of a row', () => {
  test('a task keeps its status and priority; a note has no status', () => {
    expect(factsOf({ id: 'a', type: 'task', title: 'x', status: 'waiting', priority: 3 })).toEqual({
      id: 'a',
      type: 'task',
      title: 'x',
      status: 'waiting',
      priority: 3,
    });
    expect(factsOf({ id: 'b', type: 'note', title: 'y', status: 'todo' })).toEqual({
      id: 'b',
      type: 'note',
      title: 'y',
      status: null,
    });
  });

  test('values this build does not know count as none, so a row never breaks', () => {
    expect(
      factsOf({ id: 'c', type: 'quest', title: 'z', status: 'paused', priority: 9 }),
    ).toMatchObject({ type: 'note', status: null, priority: null });
    expect(factsOf({ id: 'd', type: 'task', title: 'z', status: 'paused' }).status).toBeNull();
  });
});

describe('the status chip', () => {
  test('an open task offers every status, its own first in table order', () => {
    expect(statusChoices({ type: 'task', status: 'todo' })).toEqual([
      'inbox',
      'todo',
      'in_progress',
      'waiting',
      'done',
      'cancelled',
      'someday',
    ]);
  });

  test('a closed one is only reopened, never closed the other way', () => {
    expect(statusChoices({ type: 'follow_up', status: 'done' })).toEqual([
      'inbox',
      'todo',
      'in_progress',
      'waiting',
      'done',
      'someday',
    ]);
  });

  test('[F4.2-AC2] a type without a status has no chip', () => {
    for (const type of ['note', 'idea', 'event', 'decision'] as const) {
      expect(statusChoices({ type, status: null })).toEqual([]);
    }
  });

  test('the priorities are 1 to 4, then none', () => {
    expect(PRIORITY_CHOICES).toEqual([1, 2, 3, 4, null]);
  });
});

describe('the header checkbox', () => {
  test('[F4.2-AC10] an open task completes, a done one reopens', () => {
    expect(checkboxOf({ type: 'task', status: 'in_progress' })).toEqual({
      isChecked: false,
      action: 'complete',
    });
    expect(checkboxOf({ type: 'task', status: 'done' })).toEqual({
      isChecked: true,
      action: 'reopen',
    });
  });

  test('a cancelled task is not checked, and its checkbox reopens it', () => {
    expect(checkboxOf({ type: 'follow_up', status: 'cancelled' })).toEqual({
      isChecked: false,
      action: 'reopen',
    });
  });

  test('notes, ideas, events and decisions have none', () => {
    for (const type of ['note', 'idea', 'event', 'decision'] as const) {
      expect(checkboxOf({ type, status: null })).toBeNull();
    }
  });
});

describe('tags', () => {
  const tags = [
    { id: 't3', name: 'موردين', workspace_id: null },
    { id: 't1', name: 'ضرايب', workspace_id: 'kitchen' },
    { id: 't2', name: 'design', workspace_id: 'studio' },
    { id: 't4', name: 'Accounts', workspace_id: null },
  ];

  test("the menu offers the tenant's tags and those of the item's workspace, by name", () => {
    expect(fittingTags(tags, 'kitchen', 'en').map((tag) => tag.id)).toEqual(['t4', 't1', 't3']);
    expect(fittingTags(tags, 'studio', 'en').map((tag) => tag.id)).toEqual(['t4', 't2', 't3']);
  });

  test('the tags on the item carry their link; a link to a deleted tag is left out', () => {
    const links = [
      { id: 'l1', item_id: 'i', tag_id: 't3' },
      { id: 'l2', item_id: 'i', tag_id: 'gone' },
      { id: 'l3', item_id: 'other', tag_id: 't1' },
      { id: 'l4', item_id: 'i', tag_id: 't4' },
    ];
    expect(appliedTags(links, tags, 'i', 'en')).toEqual([
      { id: 't4', name: 'Accounts', workspace_id: null, linkId: 'l4' },
      { id: 't3', name: 'موردين', workspace_id: null, linkId: 'l1' },
    ]);
  });

  test('a lookup by id finds only that live row', () => {
    const rows = [
      { id: 'p1', deleted_at: null },
      { id: 'p2', deleted_at: '2026-12-30T00:00:00Z' },
    ];
    expect(liveRowOf(rows, 'p1')).toBe(rows[0]);
    expect(liveRowOf(rows, 'p2')).toBeUndefined();
    expect(liveRowOf(rows, null)).toBeUndefined();
    expect(liveRowOf(rows, 'p3')).toBeUndefined();
  });
});

/** A key as a browser reports it, with nothing else pressed. */
const key = (code: string, more: Partial<PressedKey> = {}): PressedKey => ({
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
  ...more,
});
const WEB = { place: 'web', isMac: false } as const;

describe('an item the device does not have', () => {
  const OPENED = Date.parse('2026-12-31T10:00:00Z');
  const online = {
    connected: true,
    connecting: false,
    downloading: false,
    downloadFailed: false,
    lastSyncedAt: undefined,
  };
  test.each([
    ['offline: nothing more will come', { ...online, connected: false }, 0, 'missing'],
    ['connecting', { ...online, connected: false, connecting: true }, 0, 'loading'],
    [
      'connecting again after a failure, which the indicator calls offline',
      { ...online, connected: false, connecting: true, downloadFailed: true },
      0,
      'missing',
    ],
    ['connected, no download since the link opened', online, 1000, 'loading'],
    ['downloading', { ...online, downloading: true }, 1000, 'loading'],
    [
      'a download ended before the link opened',
      { ...online, lastSyncedAt: '2026-12-31T09:59:59Z' },
      1000,
      'loading',
    ],
    [
      'a download ended after the link opened',
      { ...online, lastSyncedAt: '2026-12-31T10:00:01Z' },
      1000,
      'missing',
    ],
    ['the wait is over', { ...online, downloading: true }, MISSING_GRACE_MS, 'missing'],
    // Connected, nothing failed, but no download ends (PowerSync cannot apply a checkpoint while local changes wait).
    ['connected, no download ever ends: the wait is over', online, MISSING_GRACE_MS, 'missing'],
    [
      'connecting that never ends: the wait is over',
      { ...online, connected: false, connecting: true },
      MISSING_GRACE_MS,
      'missing',
    ],
  ] as const)('%s', (_, sync, after, expected) => {
    expect(missingItemState(sync, OPENED, OPENED + after)).toBe(expected);
  });
});

describe('the keys of web and desktop', () => {
  test('1 to 4 set the priority, s and t open the status and tag menus, Esc closes', () => {
    expect(itemKeyActionOf(key('Digit1'), WEB)).toEqual({ kind: 'priority', priority: 1 });
    expect(itemKeyActionOf(key('Digit4'), WEB)).toEqual({ kind: 'priority', priority: 4 });
    expect(itemKeyActionOf(key('KeyS'), WEB)).toEqual({ kind: 'menu', menu: 'status' });
    expect(itemKeyActionOf(key('KeyT'), WEB)).toEqual({ kind: 'menu', menu: 'tags' });
    expect(itemKeyActionOf(key('Escape'), WEB)).toEqual({ kind: 'close' });
    expect(itemKeyActionOf(key('Escape'), { place: 'desktop', isMac: true })).toEqual({
      kind: 'close',
    });
  });

  test('keys go by place, so the Arabic layout works: «س» is on S', () => {
    expect(itemKeyActionOf(key('KeyS', { key: 'س' }), WEB)).toEqual({
      kind: 'menu',
      menu: 'status',
    });
    expect(itemKeyActionOf(key('Digit2', { key: '٢' }), WEB)).toEqual({
      kind: 'priority',
      priority: 2,
    });
  });

  test('other keys, modifiers, 0 and 5, and typing in a field are left alone', () => {
    const field = { closest: (selector: string) => (selector.includes('input') ? {} : null) };
    for (const pressed of [
      key('Digit0'),
      key('Digit5'),
      key('KeyP'),
      key('Digit1', { ctrlKey: true }),
      key('KeyS', { shiftKey: true }),
      key('Digit1', { target: field }),
      key('KeyS', { isComposing: true }),
      key('Digit3', { defaultPrevented: true }),
    ]) {
      expect(itemKeyActionOf(pressed, WEB)).toBeUndefined();
    }
    // Esc works in a field too, as everywhere.
    expect(itemKeyActionOf(key('Escape', { target: field }), WEB)).toEqual({ kind: 'close' });
  });

  test('the page listener acts, takes the key, waits while a menu is open, and stops', () => {
    const listeners = new Set<(event: KeyboardEvent) => void>();
    let isMenuOpen = false;
    const document = {
      addEventListener: (_: string, listener: (event: KeyboardEvent) => void) =>
        listeners.add(listener),
      removeEventListener: (_: string, listener: (event: KeyboardEvent) => void) =>
        listeners.delete(listener),
      querySelector: (selector: string) =>
        isMenuOpen && selector.startsWith('[aria-modal="true"]') ? {} : null,
    };
    Object.defineProperty(globalThis, 'document', { value: document, configurable: true });
    const onAction = jest.fn((action: { kind: string }) => action.kind !== 'priority');
    try {
      const stop = listenForItemKeys({ place: 'web', onAction });
      const press = (code: string) => {
        const event = { ...key(code), preventDefault: jest.fn() };
        for (const listener of listeners) listener(event as unknown as KeyboardEvent);
        return event.preventDefault;
      };
      expect(press('Escape')).toHaveBeenCalled();
      expect(onAction).toHaveBeenLastCalledWith({ kind: 'close' });
      // Not used (a deleted item, say): the browser keeps the key.
      expect(press('Digit1')).not.toHaveBeenCalled();
      expect(press('KeyQ')).not.toHaveBeenCalled();
      expect(onAction).toHaveBeenCalledTimes(2);
      // Esc of an open menu closes the menu, not the item.
      isMenuOpen = true;
      expect(press('Escape')).not.toHaveBeenCalled();
      expect(onAction).toHaveBeenCalledTimes(2);
      stop();
      expect(listeners.size).toBe(0);
    } finally {
      Reflect.deleteProperty(globalThis, 'document');
    }
  });
});

describe('the link dawwen://i/:itemId', () => {
  test('[F4.7-AC7] opens the item from a phone, an app link and the web', () => {
    for (const link of [
      `dawwen://i/${ITEM}`,
      `https://dawwen.toctive.com/i/${ITEM}`,
      `/i/${ITEM}`,
      `/i/${ITEM}/`,
    ]) {
      expect(canonicalPathOf(link)).toBe(`/i/${ITEM}`);
    }
    expect(redirectSystemPath({ path: `dawwen://i/${ITEM}`, initial: true })).toBe(`/i/${ITEM}`);
  });

  test('a query the route does not declare is dropped, in the app and in the browser', () => {
    expect(canonicalPathOf(`dawwen://i/${ITEM}?panel=why&x=1`)).toBe(`/i/${ITEM}`);
    expect(webRedirectOf(`/i/${ITEM}?x=1`)).toBe(`/i/${ITEM}`);
    expect(webRedirectOf(`/i/${ITEM}`)).toBeNull();
  });

  test('an id in upper case is the same item, and the same person: the path is in lower case', () => {
    const upper = ITEM.toUpperCase();
    expect(canonicalPathOf(`dawwen://i/${upper}`)).toBe(`/i/${ITEM}`);
    expect(webRedirectOf(`/i/${upper}`)).toBe(`/i/${ITEM}`);
    expect(canonicalPathOf(`https://dawwen.toctive.com/people/${upper}`)).toBe(`/people/${ITEM}`);
    expect(webRedirectOf(`/people/${upper}`)).toBe(`/people/${ITEM}`);
  });

  test('anything that is not one id is no item', () => {
    for (const link of [
      'dawwen://i',
      'dawwen://i/a/b',
      'dawwen://i/<b>',
      `dawwen://i/${'a'.repeat(65)}`,
    ]) {
      expect(canonicalPathOf(link)).toBe(LINK_NOT_FOUND);
    }
  });
});
