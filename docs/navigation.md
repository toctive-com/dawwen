# Navigation

How the app is put together around its screens (E4 F4.7, `T4.7-01`). The plan's route map is in
[F4.7](plan/features/E4-organization.md#f47-app-shell--navigation-tabs-unified-inbox-today-first-run).

## The route registry

Every destination is registered once, in `packages/core/src/shell/route-map.ts`:

```ts
registerDestination({
  id: 'people',
  route: '/people', // the web path, and the path after dawwen://
  query: { filter: ['waiting'] }, // allowed values, or 'text'; others are dropped
  title_key: 'shell.people',
  owner: 'F4.4',
  milestone: 'M1',
  phoneEntry: { kind: 'me', group: 'people', order: 1 },
  sidebar: { section: 'main', order: 5 },
  emptyState: {
    copy_key: 'shell.people_empty',
    primary_action: { label_key: 'shell.add_person', command: 'person.create' },
  },
});
```

The phone tab bar, أنا, the web/desktop sidebar, the deep-link table below and the app links are made from these
rows. A feature registers its row when it ships, never before: there are no dead rows.

- `phoneEntry` is a tab at its D-063 position (Today 1, Inbox 2, Workspaces 3, دوّن 4, أنا 5), a row of أنا
  (`people`, then the groups `plan`, `reflect`, `system`), a `header` button (search), or `inside` another destination
  (a person inside People).
- `sidebar` is a part (`top`, `main`, `plan`, `reflect`, `system`, `footer`) and an order, or `null`.
- `emptyState` is required. Its actions have a `route` or a `command`; a command that the app has not wired in
  `EMPTY_STATE_COMMANDS` (apps/mobile/src/shell/screen.tsx) shows no button.
- The registry refuses a second row with the same id, route or place, a tab that D-063 does not place, and an empty
  state without copy or with an action that has both or neither of `route` and `command`.

Then:

1. Add the screen under `apps/mobile/app/` at the same path. Tabs are `app/(tabs)/<screen>`; the rows of أنا live in
   `app/(tabs)/(me)/`, so they keep their own paths and have أنا behind them. A new tab also needs its entry in
   `TAB_SCREENS` and every destination an icon in `DESTINATION_ICONS` (apps/mobile/src/shell/destinations.ts).
2. Add `title_key` and the empty-state keys to `packages/i18n/catalogs/*/shell.json` (or the feature's namespace).
3. Run `pnpm route-map`. `pnpm check` fails while the table or the app links are out of date.

`resolveRoute(destinations(), link)` tells which destination a link opens; the app tests open every registered route
from a cold start in Arabic and English (`apps/mobile/test/shell.test.tsx`).

## Frame

- Below 1024 px (phones, and medium windows until the rail of `T4.7-18`): the tab bar at the bottom, in reading
  order. Pressing the shown tab returns to its root; each tab keeps its own stack. Android Back from a tab goes to
  Today, and from Today leaves the app.
- From 1024 px: the sidebar at the start edge (right in Arabic) with search, the destinations in route-map order and
  Settings at the bottom. Search keeps the sidebar there; on a phone it opens above the tabs from the header.
- The header of every tab: the scope (F4.1) at the inline start, search and the sync indicator at the inline end.
- A screen one level below a tab has Back; its chevron points right in Arabic. On iOS the native stack swipes back
  from the right edge in Arabic (docs/spikes/RTL.md, measured on simulators).
- A link to a place this build does not have opens Today with «الحتة دي لسه مش موجودة».

## People

The screens of F4.4 (`T4.4-05`) read only what the device has synced, so they work offline.

- `/people` lists every live person, sorted by name in the language of the interface. The search matches any name a
  person is called by: the synced `entity_aliases` (by `alias_norm`) and the names of the row itself, each folded with
  `normalizePersonName` and `normalizeArabic`, so «حسن», «Hassan», «7assan» and «الواد حسن» find the same person, also one
  made offline before the server wrote its aliases. Filters keep one relationship, one business (Personal also holds
  people linked to none) or, with `?filter=waiting`, people that an open item waits on.
- `/people/:personId` has the header (other names, relationship, businesses with role titles) and the sections of F4.4
  Behavior 5. A section is a slot in `apps/mobile/src/people/sections.tsx`: `registerPersonSection({ id, order,
  Component })`. The built-in ones are waiting on them (10), I owe them (20), assigned (30), mentioned recently (40) and
  notes (60); meetings (F8.4) take 50 and facts (`T4.4-15`) 70. Items are listed across all businesses, whatever the
  active scope.
- `/people/new`, `/people/:personId/edit` and `/people/:personId/names` are the person and alias editors of `T4.4-06`.
  Their rows are registered, and their screens show the registered empty state until the editors land.

## Workspaces and projects

The Workspaces tab holds `/w`, a workspace's page `/w/:workspaceId` and a project `/p/:projectId` (F4.1, F4.2,
`T4.2-07`). They live in the route group `app/(tabs)/(w)/`, so a project keeps its own path and still has the
Workspaces tab behind it. Like People, the screens read only what the device has synced, so they work offline.

- `/w/:workspaceId` lists the workspace's projects in their groups (F4.2 Behavior 2): the groups in their `sort_key`
  order, each one folds away (`aria-expanded`), then the projects of no group. Every row shows the project's status and
  its progress, done / (total − cancelled) of its items that are not subtasks (Behavior 6). Archived projects show on
  request. The Items, People and Goals sub-tabs of the route map come with F4.5, F4.4 and F7.1.
- `/p/:projectId` has the status, the progress, the «ليه؟» line of the project's goal (F7.1; until goals sync it says
  whether one is linked), and the items: open ones by priority, closed ones folded, each with its subtasks under it.
  Its menu changes the status with the commands of `T4.2-03` (the screens offer only "reopen" → `active` from `done`
  and `archived`). Done with open items asks «فيه 3 حاجات لسه مفتوحة — أقفلهم ولا أنقلهم؟» first: closing them
  completes them (subtasks first), moving them takes them out of the project (`project.removeItems`). A move to
  another workspace shows the count first («12 حاجة هتتنقل», F4.2-AC3), then `project.move` takes the items along.
- The two pages share `ListDetail` (`apps/mobile/src/projects/layout.tsx`): from 600 px the list of the project's
  workspace stays beside the project, which is marked in it; on a phone one shows at a time, and Back from a project
  returns to its workspace's list.

## Links

Native links use `dawwen://`, the web the same path, and the production app also opens
`https://dawwen.toctive.com/…` (D-014): `associatedDomains` and the Android intent filter in `app.config.ts`, and the
`applinks` paths of `infra/web/well-known/apple-app-site-association`. The domain serves placeholders for the Team ID
and the signing fingerprints until the store accounts exist ([infra.md](infra.md#app-association-files)).

Every incoming link is rebuilt before the router reads it (02-architecture §9.7): on a phone in
`apps/mobile/app/+native-intent.tsx` (`redirectSystemPath`), in a browser by `useCanonicalWebLink`, which replaces an
address with query values the registry does not declare. `canonicalPathOf` (`apps/mobile/src/shell/links.ts`) keeps the
route's parameters and declared query values only. Capture links and sign-in answers (`parseDeepLink`) keep only their
path; their screens check the link themselves. Pages that take no values (`/sign-in`, `/passkeys`, `/auth/verify`
for the emailed link, `/dev/…`) keep their path only. Anything else, such as
another host, a look-alike one or an over-long link, opens Today with the not-found toast.

<!-- route-map:start (pnpm route-map) -->

| Route id | Deep link (also `https://dawwen.toctive.com` + path) | Phone entry | Sidebar | Owner |
|---|---|---|---|---|
| `today` | `dawwen://today` | Tab 1 | main 1 | F4.7 (M1) |
| `inbox` | `dawwen://inbox?segment=review\|unfiled\|processing\|notifications` | Tab 2 | main 2 | F4.7 (M1) |
| `search` | `dawwen://search?q=` | Header of every tab | top 1 | F3.5 (M1) |
| `workspaces` | `dawwen://w` | Tab 3 | main 3 | F4.1 (M1) |
| `workspace` | `dawwen://w/:workspaceId` | From workspaces (tab workspaces) | — | F4.1 (M1) |
| `project` | `dawwen://p/:projectId` | From workspace (tab workspaces) | — | F4.2 (M1) |
| `people` | `dawwen://people?filter=waiting` | أنا → people | main 5 | F4.4 (M1) |
| `person-new` | `dawwen://people/new` | From people (tab me) | — | F4.4 (M1) |
| `person` | `dawwen://people/:personId` | From people (tab me) | — | F4.4 (M1) |
| `person-edit` | `dawwen://people/:personId/edit` | From person (tab me) | — | F4.4 (M1) |
| `person-names` | `dawwen://people/:personId/names` | From person (tab me) | — | F4.4 (M1) |
| `me` | `dawwen://me` | Tab 5 | — | F4.7 (M1) |
| `settings` | `dawwen://settings` | أنا → system | footer 1 | F0.9 (M1) |

<!-- route-map:end -->
