// SPDX-License-Identifier: AGPL-3.0-only
// The route registry of E4 F4.7 Behavior 2: every destination of the app is registered once, and the phone tab bar, the
// أنا hub, the web/desktop sidebar, the deep-link table and the app links are made from it. A feature that ships later
// registers its row when it lands (route-map.ts) and never adds another entry point.

/** D-014: the web app, the passkeys and the app links live here. */
export const APP_HOST = 'dawwen.toctive.com';
export const APP_SCHEME = 'dawwen';

export const MILESTONES = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'] as const;
export type Milestone = (typeof MILESTONES)[number];

/**
 * The fixed tab positions of D-063 (Today · Inbox · Workspaces · دوّن · أنا). A tab that registers later, such as دوّن in
 * M2, takes its own position, so the others never move on a device that already knows them.
 */
export const TAB_POSITIONS = { today: 1, inbox: 2, workspaces: 3, agent: 4, me: 5 } as const;

/** The groups of أنا, in this order: the People row first, then Plan, Reflect and System (E4 F4.7 Behavior 2). */
export const ME_GROUPS = ['people', 'plan', 'reflect', 'system'] as const;
export type MeGroup = (typeof ME_GROUPS)[number];

/** The parts of the web/desktop sidebar from top to bottom; `footer` holds Settings (Behavior 1). */
export const SIDEBAR_SECTIONS = ['top', 'main', 'plan', 'reflect', 'system', 'footer'] as const;
export type SidebarSection = (typeof SIDEBAR_SECTIONS)[number];

/** Where a phone reaches the destination without a link. */
export type PhoneEntry =
  | { kind: 'tab'; position: (typeof TAB_POSITIONS)[keyof typeof TAB_POSITIONS] }
  | { kind: 'me'; group: MeGroup; order: number }
  /** A button in the header of every tab, such as search. */
  | { kind: 'header' }
  /** Opened from the content of another destination, such as a person from People. */
  | { kind: 'inside'; parent: string };

export type SidebarEntry = { section: SidebarSection; order: number } | null;

/** Exactly one of `route` (a registered path) and `command` (an action of the app, such as `person.create`). */
export type EmptyStateAction = { label_key: string } & (
  { route: string; command?: never } | { command: string; route?: never }
);

/** What the destination shows with nothing in it (Behavior 2): required, light Egyptian Arabic (D-061) and English. */
export interface EmptyStateSpec {
  copy_key: string;
  primary_action: EmptyStateAction;
  secondary_action?: EmptyStateAction;
  /** Instead of `copy_key` while the device is offline, for a destination that needs the server. */
  offline_copy_key?: string;
}

export interface Destination {
  /** Stable: links, last routes per tab and tests use it. */
  id: string;
  /** The path on the web and after `dawwen://`, with `:name` for a part such as an id. */
  route: string;
  /**
   * The values a `:name` part of the route may take, for a part that names one of a fixed set, such as a section of
   * Settings. A link with another value resolves to no destination. Without an entry a part takes any id.
   */
  params?: Readonly<Record<string, readonly [string, ...string[]]>>;
  /** The query parameters a link may carry: the allowed values, or `text`. Others are dropped. */
  query?: Readonly<Record<string, readonly [string, ...string[]] | 'text'>>;
  /** The name of the tab, row or sidebar entry. */
  title_key: string;
  /** The feature that owns the screen, such as `F4.7`. */
  owner: string;
  milestone: Milestone;
  phoneEntry: PhoneEntry;
  sidebar: SidebarEntry;
  emptyState: EmptyStateSpec;
}

const ID = /^[a-z][a-z-]*(\.[a-z][a-z-]*)?$/;
const ROUTE = /^(\/([a-z][a-z-]*|:[a-z][a-zA-Z]*))+$/;
const OWNER = /^F\d+\.\d+$/;
const KEY = /^[a-z_]+\.[a-z0-9_]+$/;
/** A fixed value of a route part is one of its path segments. */
const PARAM_VALUE = /^[a-z][a-z0-9-]*$/;
const COMMAND = /^[a-z][a-z_]*(\.[a-z][a-z_]*)+$/;

export class RouteRegistryError extends Error {
  override name = 'RouteRegistryError';
}

export interface RouteRegistry {
  /** Adds one destination; throws on a row that would break the tab bar, the hub, the sidebar or the links. */
  register(destination: Destination): void;
  /** In the order they were registered: the order of the route map. */
  all(): readonly Destination[];
  get(id: string): Destination | undefined;
}

export function createRouteRegistry(): RouteRegistry {
  const rows = new Map<string, Destination>();
  const fail = (id: string, why: string): never => {
    throw new RouteRegistryError(`Destination ${id}: ${why}`);
  };
  return {
    register(destination) {
      const { id, route, phoneEntry, sidebar, emptyState } = destination;
      if (!ID.test(id)) fail(id, 'the id is not lower-case words');
      if (rows.has(id)) fail(id, 'registered twice');
      if (!ROUTE.test(route)) fail(id, `bad route ${route}`);
      if (!OWNER.test(destination.owner)) fail(id, 'the owner is not a feature such as F4.7');
      if (!(MILESTONES as readonly string[]).includes(destination.milestone)) {
        fail(id, 'unknown milestone');
      }
      if (!KEY.test(destination.title_key)) fail(id, 'no title key');
      for (const other of rows.values()) {
        if (patternOf(other.route) === patternOf(route)) fail(id, `same route as ${other.id}`);
        if (samePhonePlace(other.phoneEntry, phoneEntry))
          fail(id, `same phone place as ${other.id}`);
        if (sidebar && other.sidebar?.section === sidebar.section) {
          if (other.sidebar.order === sidebar.order) fail(id, `same sidebar place as ${other.id}`);
        }
      }
      if (phoneEntry.kind === 'tab') {
        const expected = TAB_POSITIONS[id as keyof typeof TAB_POSITIONS] as number | undefined;
        if (expected !== phoneEntry.position) fail(id, 'a tab that D-063 does not place there');
        if (route.includes(':')) fail(id, 'a tab has no parameter in its route');
      }
      for (const [name, values] of Object.entries(destination.params ?? {})) {
        if (!route.split('/').includes(`:${name}`)) fail(id, `the route has no part :${name}`);
        if (values.length === 0 || !values.every((value) => PARAM_VALUE.test(value))) {
          fail(id, `bad values of :${name}`);
        }
      }
      if (phoneEntry.kind === 'me' && route.includes(':')) fail(id, 'an أنا row has no parameter');
      if (phoneEntry.kind === 'inside' && !rows.has(phoneEntry.parent)) {
        fail(id, `its parent ${phoneEntry.parent} is not registered before it`);
      }
      checkEmptyState(id, emptyState, fail);
      rows.set(id, Object.freeze({ ...destination }));
    },
    all: () => [...rows.values()],
    get: (id) => rows.get(id),
  };
}

function checkEmptyState(
  id: string,
  state: EmptyStateSpec | undefined,
  fail: (id: string, why: string) => never,
): void {
  if (!state) fail(id, 'no emptyState');
  else {
    if (!KEY.test(state.copy_key)) fail(id, 'the empty state has no copy key');
    if (state.offline_copy_key !== undefined && !KEY.test(state.offline_copy_key)) {
      fail(id, 'bad offline copy key');
    }
    for (const action of [state.primary_action, state.secondary_action]) {
      if (action === undefined) continue;
      if (!KEY.test(action.label_key)) fail(id, 'an empty-state action has no label key');
      const hasRoute = typeof action.route === 'string';
      if (hasRoute === (typeof action.command === 'string')) {
        fail(id, 'an empty-state action needs exactly one of route and command');
      }
      if (hasRoute && !ROUTE.test(action.route)) fail(id, 'bad empty-state route');
      if (!hasRoute && !COMMAND.test(action.command)) fail(id, 'bad empty-state command');
    }
  }
}

function samePhonePlace(a: PhoneEntry, b: PhoneEntry): boolean {
  if (a.kind === 'tab' && b.kind === 'tab') return a.position === b.position;
  if (a.kind === 'me' && b.kind === 'me') return a.group === b.group && a.order === b.order;
  return false;
}

/** `/people/:personId` and `/people/:id` are the same route. */
const patternOf = (route: string) => route.replaceAll(/:[a-zA-Z]+/g, ':');

/** The phone tabs in D-063 order. Before M2 there are four: the دوّن tab is not registered yet. */
export function tabsOf(destinations: readonly Destination[]): Destination[] {
  return destinations
    .filter((d) => d.phoneEntry.kind === 'tab')
    .sort((a, b) => positionOf(a) - positionOf(b));
}

const positionOf = (d: Destination) => (d.phoneEntry.kind === 'tab' ? d.phoneEntry.position : 0);
const orderOf = (d: Destination) =>
  d.phoneEntry.kind === 'me' ? d.phoneEntry.order : (d.sidebar?.order ?? 0);

/** The rows of أنا by group; a group without a registered row is left out (no dead rows). */
export function meHubOf(
  destinations: readonly Destination[],
): { group: MeGroup; rows: Destination[] }[] {
  return ME_GROUPS.map((group) => ({
    group,
    rows: destinations
      .filter((d) => d.phoneEntry.kind === 'me' && d.phoneEntry.group === group)
      .sort((a, b) => orderOf(a) - orderOf(b)),
  })).filter(({ rows }) => rows.length > 0);
}

/** The sidebar of web and desktop by section, top to bottom. */
export function sidebarOf(
  destinations: readonly Destination[],
): { section: SidebarSection; rows: Destination[] }[] {
  return SIDEBAR_SECTIONS.map((section) => ({
    section,
    rows: destinations
      .filter((d) => d.sidebar?.section === section)
      .sort((a, b) => (a.sidebar?.order ?? 0) - (b.sidebar?.order ?? 0)),
  })).filter(({ rows }) => rows.length > 0);
}

/**
 * The tab a destination lives under on a phone: a tab itself, أنا for its rows, the tab of the parent for one opened from
 * another. A header destination (search) opens above the tabs and has none.
 */
export function tabOf(destinations: readonly Destination[], id: string): string | undefined {
  const byId = new Map(destinations.map((d) => [d.id, d]));
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const entry = current.phoneEntry;
    if (entry.kind === 'tab') return current.id;
    if (entry.kind === 'me') return 'me';
    if (entry.kind === 'header') return undefined;
    current = byId.get(entry.parent);
  }
  return undefined;
}

/** The sidebar row that is lit for a destination: itself, or the row of the one it was opened from. */
export function sidebarRowOf(destinations: readonly Destination[], id: string): string | undefined {
  const byId = new Map(destinations.map((d) => [d.id, d]));
  let current = byId.get(id);
  for (let depth = 0; current && depth < destinations.length; depth += 1) {
    if (current.sidebar) return current.id;
    if (current.phoneEntry.kind !== 'inside') return undefined;
    current = byId.get(current.phoneEntry.parent);
  }
  return undefined;
}
