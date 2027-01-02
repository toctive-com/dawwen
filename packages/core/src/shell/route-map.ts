// SPDX-License-Identifier: AGPL-3.0-only
// The route map (E4 F4.7 Behavior 2, the normative table there). One row per destination that this build has; a
// destination that has not shipped is not registered, so the tab bar, أنا and the sidebar never show a dead row. A feature
// registers its own row here when it lands. docs/navigation.md has the generated deep-link table (`pnpm route-map`).
import { SETTINGS_SECTION_IDS } from '../settings/sections.js';
import { createRouteRegistry, type Destination } from './destinations.js';

const registry = createRouteRegistry();

export const registerDestination = (destination: Destination): void => {
  registry.register(destination);
};

/** Every registered destination, in route-map order. */
export const destinations = (): readonly Destination[] => registry.all();

export const destinationOf = (id: string): Destination | undefined => registry.get(id);

registerDestination({
  id: 'today',
  route: '/today',
  title_key: 'shell.today',
  owner: 'F4.7',
  milestone: 'M1',
  phoneEntry: { kind: 'tab', position: 1 },
  sidebar: { section: 'main', order: 1 },
  emptyState: {
    copy_key: 'shell.today_empty',
    primary_action: { label_key: 'shell.record_first', command: 'capture.voice' },
  },
});

registerDestination({
  id: 'inbox',
  route: '/inbox',
  query: { segment: ['review', 'unfiled', 'processing', 'notifications'] },
  title_key: 'shell.inbox',
  owner: 'F4.7',
  milestone: 'M1',
  phoneEntry: { kind: 'tab', position: 2 },
  sidebar: { section: 'main', order: 2 },
  emptyState: {
    copy_key: 'shell.inbox_empty',
    primary_action: { label_key: 'shell.record_first', command: 'capture.voice' },
  },
});

registerDestination({
  id: 'search',
  route: '/search',
  query: { q: 'text' },
  title_key: 'shell.search',
  owner: 'F3.5',
  milestone: 'M1',
  phoneEntry: { kind: 'header' },
  sidebar: { section: 'top', order: 1 },
  emptyState: {
    copy_key: 'shell.search_empty',
    primary_action: { label_key: 'shell.write_it', command: 'capture.text' },
  },
});

registerDestination({
  id: 'workspaces',
  route: '/w',
  title_key: 'shell.workspaces',
  owner: 'F4.1',
  milestone: 'M1',
  phoneEntry: { kind: 'tab', position: 3 },
  sidebar: { section: 'main', order: 3 },
  emptyState: {
    copy_key: 'shell.workspaces_empty',
    primary_action: { label_key: 'shell.add_workspace', command: 'workspace.create' },
  },
});

// The tag manager (F4.2 Behavior 5, T4.2-09): rename, merge with its preview, delete. Tags are tenant-wide or of one
// workspace, so it sits under the Workspaces tab, registered before `/w/:workspaceId`, which would read "tags" as an id.
registerDestination({
  id: 'tags',
  route: '/w/tags',
  title_key: 'shell.tags',
  owner: 'F4.2',
  milestone: 'M2',
  phoneEntry: { kind: 'inside', parent: 'workspaces' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.tags_empty',
    primary_action: { label_key: 'shell.workspaces', route: '/w' },
  },
});

// A workspace's page: its projects in their groups (F4.2, T4.2-07). The Items, People and Goals sub-tabs of the route map
// come with F4.5, F4.4 and F7.1, and `?view=` with the views of F4.5: `calendar` (T4.5-09) with its own `calendar`
// (day, 3 days, week, month) and `day` (the `YYYY-MM-DD` it shows); list, board and timeline join when they land.
registerDestination({
  id: 'workspace',
  route: '/w/:workspaceId',
  query: {
    view: ['calendar'],
    calendar: ['day', 'three_days', 'week', 'month'],
    day: 'text',
  },
  title_key: 'shell.workspace',
  owner: 'F4.1',
  milestone: 'M1',
  phoneEntry: { kind: 'inside', parent: 'workspaces' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.workspace_missing',
    primary_action: { label_key: 'shell.workspaces', route: '/w' },
  },
});

registerDestination({
  id: 'project',
  route: '/p/:projectId',
  title_key: 'shell.project',
  owner: 'F4.2',
  milestone: 'M1',
  phoneEntry: { kind: 'inside', parent: 'workspace' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.project_missing',
    primary_action: { label_key: 'shell.workspaces', route: '/w' },
  },
});

// The group manager of a workspace (F4.2 Behavior 2, T4.2-09): create, rename, order and delete its project groups, and
// put each project in one.
registerDestination({
  id: 'project-groups',
  route: '/w/:workspaceId/groups',
  title_key: 'shell.project_groups',
  owner: 'F4.2',
  milestone: 'M2',
  phoneEntry: { kind: 'inside', parent: 'workspace' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.workspace_missing',
    primary_action: { label_key: 'shell.workspaces', route: '/w' },
  },
});

registerDestination({
  id: 'people',
  route: '/people',
  query: { filter: ['waiting'] },
  title_key: 'shell.people',
  owner: 'F4.4',
  milestone: 'M1',
  phoneEntry: { kind: 'me', group: 'people', order: 1 },
  // Fifth from M2: دوّن (4) is inserted before it when F3.1 registers.
  sidebar: { section: 'main', order: 5 },
  emptyState: {
    copy_key: 'shell.people_empty',
    primary_action: { label_key: 'shell.add_person', command: 'person.create' },
  },
});

// The person editor and the alias editor (T4.4-06). `/people/new` is registered before `/people/:personId`, which would
// read "new" as an id. The editor of a person that is not here, deleted or never synced, shows the person's "not here"
// state; the new-person editor always has its form, and its state is only the registry's required fallback.
registerDestination({
  id: 'person-new',
  route: '/people/new',
  title_key: 'shell.add_person',
  owner: 'F4.4',
  milestone: 'M1',
  phoneEntry: { kind: 'inside', parent: 'people' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.person_missing',
    primary_action: { label_key: 'shell.all_people', route: '/people' },
  },
});

registerDestination({
  id: 'person',
  route: '/people/:personId',
  title_key: 'shell.person',
  owner: 'F4.4',
  milestone: 'M1',
  phoneEntry: { kind: 'inside', parent: 'people' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.person_missing',
    primary_action: { label_key: 'shell.all_people', route: '/people' },
  },
});

registerDestination({
  id: 'person-edit',
  route: '/people/:personId/edit',
  title_key: 'shell.person_edit',
  owner: 'F4.4',
  milestone: 'M1',
  phoneEntry: { kind: 'inside', parent: 'person' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.person_missing',
    primary_action: { label_key: 'shell.all_people', route: '/people' },
  },
});

registerDestination({
  id: 'person-names',
  route: '/people/:personId/names',
  title_key: 'shell.person_names',
  owner: 'F4.4',
  milestone: 'M1',
  phoneEntry: { kind: 'inside', parent: 'person' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.person_missing',
    primary_action: { label_key: 'shell.all_people', route: '/people' },
  },
});

registerDestination({
  id: 'me',
  route: '/me',
  title_key: 'shell.me',
  owner: 'F4.7',
  milestone: 'M1',
  // Tab 5 from M2; until then the fourth of four. Its rows are the sections of the sidebar.
  phoneEntry: { kind: 'tab', position: 5 },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.me_empty',
    primary_action: { label_key: 'shell.settings', route: '/settings' },
  },
});

registerDestination({
  id: 'settings',
  route: '/settings',
  title_key: 'shell.settings',
  owner: 'F0.9',
  milestone: 'M1',
  phoneEntry: { kind: 'me', group: 'system', order: 9 },
  sidebar: { section: 'footer', order: 1 },
  emptyState: {
    copy_key: 'shell.settings_empty',
    primary_action: { label_key: 'shell.today', route: '/today' },
  },
});

registerDestination({
  id: 'settings-section',
  route: '/settings/:section',
  params: { section: SETTINGS_SECTION_IDS },
  title_key: 'shell.settings',
  owner: 'F0.9',
  milestone: 'M1',
  phoneEntry: { kind: 'inside', parent: 'settings' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.settings_section_soon',
    primary_action: { label_key: 'shell.settings', route: '/settings' },
  },
});

// The item screen (E4 F4.2 Behavior 8, T4.2-08): one screen for every type of item, opened from any list. A sheet over
// the list on a phone, a panel at the end of a wide window; a cold link opens it over Today, its parent here. The "ليه؟"
// panel (`?panel=why`) is declared by F2.7 when it lands.
registerDestination({
  id: 'item',
  route: '/i/:itemId',
  title_key: 'shell.item',
  owner: 'F4.2',
  milestone: 'M1',
  phoneEntry: { kind: 'inside', parent: 'today' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.item_missing',
    primary_action: { label_key: 'shell.today', route: '/today' },
  },
});

// The morning brief (E5 F5.2 Behavior 5–6, T5.2-06): a day or `today`, from the brief notification, the Today card and car
// mode; `autoplay=1` starts it without a tap. Above Today, its parent.
registerDestination({
  id: 'brief',
  route: '/brief/:date',
  query: { autoplay: ['1'] },
  title_key: 'shell.brief',
  owner: 'F5.2',
  milestone: 'M2',
  phoneEntry: { kind: 'inside', parent: 'today' },
  sidebar: null,
  emptyState: {
    copy_key: 'shell.brief_missing',
    primary_action: { label_key: 'shell.today', route: '/today' },
  },
});
