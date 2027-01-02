// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  createRouteRegistry,
  type Destination,
  destinations,
  meHubOf,
  RouteRegistryError,
  sidebarOf,
  sidebarRowOf,
  tabOf,
  tabsOf,
} from '../index.js';

const row = (patch: Partial<Destination> & Pick<Destination, 'id' | 'route'>): Destination => ({
  title_key: 'shell.today',
  owner: 'F4.7',
  milestone: 'M1',
  phoneEntry: { kind: 'header' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.today_empty',
    primary_action: { label_key: 'shell.today', route: '/today' },
  },
  ...patch,
});

const M2_ROWS = new Set(['tags', 'project-groups', 'brief']);

describe('the route map of this build', () => {
  const all = destinations();

  test('[F4.7-AC14] every destination has an empty state with copy and a primary action', () => {
    for (const d of all) {
      expect(d.emptyState.copy_key, d.id).toMatch(/^shell\./);
      const action = d.emptyState.primary_action;
      expect(action.label_key, d.id).toBeTruthy();
      expect(Boolean(action.route) !== Boolean(action.command), d.id).toBe(true);
    }
  });

  test('ids and routes are unique, and each has an owner and a milestone', () => {
    expect(new Set(all.map((d) => d.id)).size).toBe(all.length);
    expect(new Set(all.map((d) => d.route)).size).toBe(all.length);
    for (const d of all) {
      expect(d.owner, d.id).toMatch(/^F\d+\.\d+$/);
      // The managers of tags and groups are the first M2 rows (T4.2-09); the rest shipped in M1.
      expect(d.milestone, d.id).toBe(M2_ROWS.has(d.id) ? 'M2' : 'M1');
    }
  });

  test('[F4.7-AC11] before M2 the phone has four tabs: Today · Inbox · Workspaces · أنا', () => {
    expect(tabsOf(all).map((d) => d.id)).toEqual(['today', 'inbox', 'workspaces', 'me']);
  });

  test('a route of an empty-state action is a registered destination', () => {
    const routes = new Set(all.map((d) => d.route));
    for (const d of all) {
      for (const action of [d.emptyState.primary_action, d.emptyState.secondary_action]) {
        if (action?.route) expect(routes, d.id).toContain(action.route);
      }
    }
  });

  test('أنا starts with People, and Settings is in System', () => {
    expect(meHubOf(all).map(({ group, rows }) => [group, rows.map((d) => d.id)])).toEqual([
      ['people', ['people']],
      ['system', ['settings']],
    ]);
  });

  test('the sidebar has search on top, the destinations in route-map order and Settings at the bottom', () => {
    expect(sidebarOf(all).map(({ section, rows }) => [section, rows.map((d) => d.id)])).toEqual([
      ['top', ['search']],
      ['main', ['today', 'inbox', 'workspaces', 'people']],
      ['footer', ['settings']],
    ]);
  });

  test('each destination lives under its tab on a phone', () => {
    expect(Object.fromEntries(all.map((d) => [d.id, tabOf(all, d.id)]))).toEqual({
      today: 'today',
      inbox: 'inbox',
      search: undefined,
      workspaces: 'workspaces',
      tags: 'workspaces',
      workspace: 'workspaces',
      'project-groups': 'workspaces',
      project: 'workspaces',
      people: 'me',
      'person-new': 'me',
      person: 'me',
      'person-edit': 'me',
      'person-names': 'me',
      me: 'me',
      settings: 'me',
      'settings-section': 'me',
      // Opened from any list; a cold link opens it over Today.
      item: 'today',
      // From the brief notification and the Today card (F5.2).
      brief: 'today',
    });
    expect(tabOf(all, 'letters')).toBeUndefined();
  });

  test('a person lights the People row of the sidebar; أنا has none', () => {
    expect(sidebarRowOf(all, 'person')).toBe('people');
    expect(sidebarRowOf(all, 'person-edit')).toBe('people');
    expect(sidebarRowOf(all, 'today')).toBe('today');
    expect(sidebarRowOf(all, 'me')).toBeUndefined();
  });

  test('a project lights the Workspaces row, through its workspace', () => {
    expect(sidebarRowOf(all, 'project')).toBe('workspaces');
    expect(sidebarRowOf(all, 'workspace')).toBe('workspaces');
    expect(sidebarRowOf(all, 'project-groups')).toBe('workspaces');
    expect(sidebarRowOf(all, 'tags')).toBe('workspaces');
  });

  test('[F4.2-AC7] an item has no row of its own: no tab, no أنا row, no sidebar row', () => {
    const item = all.find((d) => d.id === 'item');
    expect(item).toMatchObject({ route: '/i/:itemId', owner: 'F4.2', sidebar: null });
    expect(item?.phoneEntry).toEqual({ kind: 'inside', parent: 'today' });
    expect(sidebarRowOf(all, 'item')).toBe('today');
  });

  test('[T0.9-01] a section of Settings lights the Settings row', () => {
    expect(sidebarRowOf(all, 'settings-section')).toBe('settings');
  });
});

describe('registering', () => {
  const failsWith = (rows: Destination[], message: RegExp) => {
    const registry = createRouteRegistry();
    let error: unknown;
    try {
      for (const r of rows) registry.register(r);
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(RouteRegistryError);
    expect((error as Error).message).toMatch(message);
  };

  test('[F4.7-AC14] a destination without an empty state is refused', () => {
    const registry = createRouteRegistry();
    const bad = { ...row({ id: 'letters', route: '/letters' }), emptyState: undefined };
    expect(() => registry.register(bad as unknown as Destination)).toThrow(/no emptyState/);
  });

  test.each<[string, Destination[], RegExp]>([
    ['the same id twice', [row({ id: 'a', route: '/a' }), row({ id: 'a', route: '/b' })], /twice/],
    [
      'the same route',
      [row({ id: 'a', route: '/a/:id' }), row({ id: 'b', route: '/a/:other' })],
      /same route/,
    ],
    ['a bad route', [row({ id: 'a', route: 'a' })], /bad route/],
    [
      'fixed values for a part the route does not have',
      [row({ id: 'a', route: '/a/:id', params: { other: ['x'] } })],
      /no part :other/,
    ],
    [
      'a fixed value that is no path segment',
      [row({ id: 'a', route: '/a/:id', params: { id: ['X Y'] } })],
      /bad values of :id/,
    ],
    ['a bad owner', [row({ id: 'a', route: '/a', owner: 'shell' })], /owner/],
    [
      'a tab at another position than D-063 gives',
      [row({ id: 'inbox', route: '/inbox', phoneEntry: { kind: 'tab', position: 1 } })],
      /D-063/,
    ],
    [
      'a tab nobody placed',
      [row({ id: 'feed', route: '/feed', phoneEntry: { kind: 'tab', position: 4 } })],
      /D-063/,
    ],
    [
      'two rows in one place of أنا',
      [
        row({ id: 'a', route: '/a', phoneEntry: { kind: 'me', group: 'plan', order: 1 } }),
        row({ id: 'b', route: '/b', phoneEntry: { kind: 'me', group: 'plan', order: 1 } }),
      ],
      /same phone place/,
    ],
    [
      'two rows in one place of the sidebar',
      [
        row({ id: 'a', route: '/a', sidebar: { section: 'plan', order: 1 } }),
        row({ id: 'b', route: '/b', sidebar: { section: 'plan', order: 1 } }),
      ],
      /same sidebar place/,
    ],
    [
      'a parent that is not registered',
      [row({ id: 'a', route: '/a/:id', phoneEntry: { kind: 'inside', parent: 'b' } })],
      /parent/,
    ],
    [
      'an action with a route and a command',
      [
        row({
          id: 'a',
          route: '/a',
          emptyState: {
            copy_key: 'shell.a',
            primary_action: { label_key: 'shell.b', route: '/a', command: 'a.b' } as never,
          },
        }),
      ],
      /exactly one/,
    ],
    [
      'an action with neither',
      [
        row({
          id: 'a',
          route: '/a',
          emptyState: { copy_key: 'shell.a', primary_action: { label_key: 'shell.b' } as never },
        }),
      ],
      /exactly one/,
    ],
  ])('refuses %s', (_, rows, message) => {
    failsWith(rows, message);
  });

  test('a registered row cannot be changed afterwards', () => {
    const registry = createRouteRegistry();
    registry.register(row({ id: 'a', route: '/a' }));
    expect(() => {
      (registry.get('a') as { route: string }).route = '/b';
    }).toThrow(TypeError);
  });
});
