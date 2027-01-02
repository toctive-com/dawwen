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
- `params` fixes the values of a `:name` part of the route, for a part that names one of a set: the section of
  `/settings/:section` takes only the ids of `SETTINGS_SECTIONS`, and any other value resolves to no destination.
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
  The scope chip opens the switcher (`T4.1-06`): a sheet on a phone, a popover on web and desktop. «كل الشركات / All
  businesses» is pinned first, then the live workspaces in the order of the user; from eight workspaces a search field
  matches the name and the other name, folded with `normalizeArabic`. On web and desktop `Ctrl/Cmd+0` shows the
  portfolio and `Ctrl/Cmd+1…9` the workspace at that place. The choice is stored on the device only (`active_scope`).
  The list and the keys load with `import()`, so the first route of the web build does not carry them.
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
- `/people/:personId` has the header (other names, relationship, businesses with role titles, and Call and WhatsApp when
  the person has a number) and the sections of F4.4 Behavior 5. Call and WhatsApp open the phone's own apps with
  `tel:+20…` and `https://wa.me/<digits>` (`wa_id` first, then the phone) through `Linking`; Dawwen sends nothing. When no
  app takes the link, such as `tel:` on a tablet, a message says so. A section is a slot in `apps/mobile/src/people/sections.tsx`: `registerPersonSection({ id, order,
  Component })`. The built-in ones are waiting on them (10), I owe them (20), assigned (30), mentioned recently (40) and
  notes (60); meetings (F8.4) take 50 and facts (`T4.4-15`) 70. Items are listed across all businesses, whatever the
  active scope.
- `/people/new` and `/people/:personId/edit` are the person editor (`T4.4-06`): name, other spelling, phone, email,
  relationship, businesses with a role in each, and notes. It writes the local commands of `T4.4-03` (`people.create`,
  `people.update` with only the changed fields, `people.linkWorkspace`/`unlinkWorkspace`), so it works offline. A phone
  is parsed as Egyptian unless it has a country code («010 1234 5678» → `+201012345678`, `normalizePhone`); one that
  does not parse is no error of the form: the person is saved, the typed text is kept at the end of the notes, and the
  field says so (F4.4-AC2). Delete is the soft `people.delete`, after a confirmation, and returns to the list.
- `/people/:personId/names` lists the names a person is known by: those from the person's own names (changed by a rename
  in the editor) and the other names and nicknames. Adding and removing those are the online-only `people.addAlias` and
  `people.removeAlias`; until the online command route `POST /v1/commands` exists, `useAliasWriter()` of
  `apps/mobile/src/people/alias-writer.ts` returns nothing and the screen says the controls are coming.
- A deleted person, or one this device does not have, has no page, editor or names screen: each shows the registered
  "not here" state. Their aliases stop routing on the server when they are deleted (`docs/commands.md`).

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

## Quick capture

The sheet of F1.3 (`T1.3-01`) lives above every screen, in `apps/mobile/src/capture/quick-capture.tsx`, and keeps what
is written while it is closed, the device turns or the window is resized. Anything opens it with `openQuickCapture()`
(`src/capture/quick-capture-store.ts`):

- the "+" at the inline end of the bar of Today and Inbox (`QuickCaptureButton`, the `actions` of `DestinationScreen`);
- an empty state whose action is the command `capture.text`, such as search;
- the link `dawwen://capture/text`: `canonicalPathOf` opens `/capture/text` (`app/capture/text.tsx`), which opens the
  sheet and goes back to the screen that was open, or to Today at a cold start. The link only opens the sheet;
- later the keyboard icon of the recording overlay (F1.1) and the capture-menu chevron (D-075), with the same call.

From the bottom on a phone, in the middle and at most 560 wide from 600 px (D-100). On the web and the desktop
`Mod+Enter` saves (`SAVE_KEYS`; Enter is a new line); the keyboard shortcuts that open it are `T1.3-08`. Save hands
`{ text, mode, isExternal, workspaceId }` to the writer given to `QuickCaptureHost` (`save`), which runs the commands of
`T1.3-04`; until it is given, Save is off and says so, and in plain mode it also waits for a workspace. The
`TokenSuggestions` of `T1.3-03` complete the `#tag` or `@person` at the caret under the field.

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
| `tags` | `dawwen://w/tags` | From workspaces (tab workspaces) | — | F4.2 (M2) |
| `workspace` | `dawwen://w/:workspaceId?view=calendar&calendar=day\|three_days\|week\|month&day=` | From workspaces (tab workspaces) | — | F4.1 (M1) |
| `project` | `dawwen://p/:projectId` | From workspace (tab workspaces) | — | F4.2 (M1) |
| `project-groups` | `dawwen://w/:workspaceId/groups` | From workspace (tab workspaces) | — | F4.2 (M2) |
| `people` | `dawwen://people?filter=waiting` | أنا → people | main 5 | F4.4 (M1) |
| `person-new` | `dawwen://people/new` | From people (tab me) | — | F4.4 (M1) |
| `person` | `dawwen://people/:personId` | From people (tab me) | — | F4.4 (M1) |
| `person-edit` | `dawwen://people/:personId/edit` | From person (tab me) | — | F4.4 (M1) |
| `person-names` | `dawwen://people/:personId/names` | From person (tab me) | — | F4.4 (M1) |
| `person-merge` | `dawwen://people/:personId/merge` | From person (tab me) | — | F4.4 (M2) |
| `me` | `dawwen://me` | Tab 5 | — | F4.7 (M1) |
| `settings` | `dawwen://settings` | أنا → system | footer 1 | F0.9 (M1) |
| `settings-section` | `dawwen://settings/:section` | From settings (tab me) | — | F0.9 (M1) |
| `item` | `dawwen://i/:itemId` | From today (tab today) | — | F4.2 (M1) |

<!-- route-map:end -->

## Settings

Settings (F0.9, `T0.9-01`) is one destination with a section per row of the IA, in
`packages/core/src/settings/sections.ts`: Account & devices, Language & region, Time & prayer, Prayer & seasons
(«الصلاة والمواسم», F5.6), Workday & energy, Notifications, Workspaces, Capture, Accessibility & feedback, Privacy & data, Assistant, AI models, AI usage & budget,
About. `dawwen://settings/<section>` (for example `dawwen://settings/usage`) opens one, with the list behind it.

- From 600 px the list is at the start and the chosen section beside it (`ListDetail`); its row is marked
  (`ListItem isSelected`, `aria-current`). Choosing another section replaces the open one, so the Back button of the bar leaves Settings.
- On a phone the list is the screen, a section covers it and the bar names the section; Back returns to the list,
  then to أنا. The title of the bar takes the keyboard focus when the list hides or returns.
- Settings search, at the top of the list, matches the start of each word of a section's name, summary and keywords
  (`settings.section_*_keywords`), in Arabic and English whatever the interface speaks, with the Arabic fold of search
  (`normalizeArabic`) and without «ال». Names hit first. Enter opens the first hit; the count is read out.
- A section whose task has not shipped says it is coming. A section owned by another destination (`linksTo`, such as
  Workspaces) links there.

### Language & region

`apps/mobile/src/settings/content/language.tsx` (`T0.9-02`): language, numerals (Western `latn` by default, D-062),
theme, time zone (Cairo by default), week start (Saturday, D-036) and where «بكرة» begins (Fajr, D-037). Each choice is
the account's: it is written with `settings.update` (`general` for numerals and the zone, `time_prefs` for the week
start and the day boundary), applies on the device at once, also offline, and syncs to the others. Until the first sync brings
the settings row, `settings.update` has nothing to change on the device (`E_NOT_FOUND`), so those four choices wait
(«هتبقى متاحة أول ما الإعدادات تتزامن…»); language and theme work at once. A refused write shows its `errorText`.

The section also holds the other F2.4 readings of `time_prefs` (`T2.4-10`): how a bare hour reads
(`bare_hour_policy`: `waking_window` by default, or `ask`, which always asks which reading of 7–11 is meant, F2.4 R03),
and what «آخر الأسبوع» and «آخر الشهر» mean. `week_end_convention` and `month_end_convention` have one value each for
now, so they are shown, not chosen: the last workday of the week (from the effective work week, Friday by default,
D-097/D-098) and the last day of the month.

The owner's zone never follows the device by itself. When this device's own zone moves away from the zone it last
settled in (`local_kv.seen_zone`), the frame asks «إنت مسافر؟ نغيّر التوقيت؟» (`apps/mobile/src/settings/travel-prompt.tsx`,
checked again whenever the app comes to the front). Either answer settles the device in its new zone, so each move is
asked about once; a move to where the owner's zone already is settles without a question. A change of the owner's
zone made on another device is no move of this one, so devices never ask each other back and forth. The first run
settles where the device is without asking. Nothing is decided before both the settings row and `local_kv` have
loaded. Aliases of one zone (`Egypt`, `Africa/Cairo`) count as one. The section offers the device zone as a button,
and any other zone from a searchable sheet. The browser tests run in `Africa/Cairo` (`timezoneId` in
`e2e/playwright.config.ts`); `e2e/language-region.spec.ts` sets another zone.

The digits (`user_settings.numerals`) and the form of address (`address_gender`) of the account reach every text of
the app: `SyncedSettings` passes them to `I18nProvider` (`LanguageSync.adoptReader`), and they return to Western digits
and neutral wording at sign-out.

### Prayer & seasons and the prayer display

`apps/mobile/src/settings/content/prayer.tsx` (E5 F5.6, `T5.6-05`) holds the values of the prayer features, not their
switches: the religious switches are F0.9's (`T0.9-13`, in Time & prayer) and the page links there. It has the city
(`CitySetting`), the method, today's table (the same `PrayerTimes` as Time & prayer) and three minute steppers, each
written with `settings.update` (`religious_prefs`): the time the planner keeps free at each prayer
(`prayer_buffer_min`), the Jumu'ah block (`jumuah_block_min`, at least 15) and the quiet after the adhan
(`prayer_quiet_min`, 0 is off). With `religious_features_enabled` off or unanswered the values are hidden, not deleted
(D-038); a value whose feature is off says it is not used.

The prayer display (`apps/mobile/src/prayer/`) never computes a prayer time: `prayer-model.ts` asks `core/time/prayer`
for the chosen city's coordinates on the city's calendar. Its gate is `religiousSwitches` of
`settings/content/time-model.ts` (the main switch and `features.prayer_display`), to be replaced by `readReligiousPrefs`
of `packages/core/src/planning/prefs.ts` once that is on main.

- **Today's header** has `NextPrayerChip`: the next prayer («العصر بعد تلت ساعة», Jumu'ah on a Friday) and its full
  sentence for screen readers. It changes at the turn of each minute. The chip is not a live region: screen readers hear
  the countdown only at 60, 30, 15, 5 and 1 minutes left (`ANNOUNCE_AT_MINUTES`), through `announce` on phones and a
  polite `aria-live` region on the web.
- **Calendar markers:** `DayPrayerMarkers` (`prayer-markers.tsx`) draws a line at each prayer of one day column with
  `slotBox` of `time-grid.ts`; it ignores touches and names itself («المغرب الساعة …»). The calendar view (`T4.5-09`)
  mounts one per day column.

### Assistant

`apps/mobile/src/settings/content/agent.tsx` with `agent-address.tsx` (`T0.9-15`): how «دوّن» addresses the owner.
The form of address is `ai_prefs.address_form` (`enta`, informal «إنت», by default, or `hadretak`, formal «حضرتك»;
D-034), written with `settings.update` on `ai_prefs`. The grammatical gender is the scalar column
`user_settings.address_gender`, written on `general`: masculine (`m`), feminine (`f`) or not set (NULL, the default:
never seeded, D-101). Not set gives neutral wording in the app's catalogs, in pushes and in the agent's prompts; a
change reaches every text of the app at once, as above. Both choices wait for the synced settings row, like those of
Language & region. The reply voice and its speed (F3.3, `T3.3-06`) are a part of this section of their own.

To fill a section: build its screen in `apps/mobile/src/settings/content/` and add it to `SECTION_CONTENT`
(`apps/mobile/src/settings/section-screen.tsx`). To add a section: a row in `SETTINGS_SECTIONS` with its title,
summary and keywords keys in `packages/i18n/catalogs/*/settings.json`, an icon in `SECTION_ICONS`
(`apps/mobile/src/settings/sections.ts`), then `pnpm i18n` and `pnpm route-map`.

### Workday & energy

`apps/mobile/src/settings/content/workday.tsx`: the user's work week, `time_prefs.work_days` and `work_hours` (every day
09:00–21:00 by default, D-097), and for each business whether it follows that week or keeps its own, such as a
restaurant's opening hours (`workspaces.work_days`/`work_hours`; NULL follows the user, `workspace.update` writes it).
Both use the shared control `WorkWeekEditor` (`apps/mobile/src/settings/work-week-editor.tsx`, `T2.4-10`): one line per
day in the order of the week, a workday or not, each with its hours (an end before the start ends after midnight). Taps
change a draft, and one save writes it as `work_days` plus one span per distinct pair of hours
(`work-week-model.ts`). The last workday cannot be turned off. The onboarding step of F4.7 is meant to reuse the same
control. Time & prayer still shows the days off, the same `work_days` seen from the other side.

Below the weeks, the hourly energy profile (F5.5, `T0.9-04`): `planning_prefs.energy_profile`, one level per hour
(`high`/`medium`/`low`/`off`), «عادي» by default. `EnergyEditor` (`apps/mobile/src/settings/energy-editor.tsx`) offers
the presets of `core/planning/energy.ts` (`ENERGY_PRESETS`: «عادي», «صباحي», «بالليل»; any other profile shows as
custom) and paints hours: choose a level, then tap the hours in the `LevelGrid` of `packages/ui`, each of which shows and says
its hour and level in words. Like the work week it keeps a draft and saves it as one `settings.update` of `planning_prefs`.

### Report a problem

«بلّغ عن مشكلة» (`T0.9-16`) is a button in About, and later in capture detail (`T1.1-13` passes the capture's ids to
`ReportProblemButton`, `apps/mobile/src/report/report-problem.tsx`). Its sheet lists the ids it will use and opens a
new GitHub issue with the `dogfood-capture` form (`.github/ISSUE_TEMPLATE/dogfood-capture.yml`) in the browser; the
app sends nothing itself. The repository is public (D-006), so the draft holds ids only: capture id, app version,
platform, OS version, form factor, locale, sync state and pipeline state. `reportIdsOf` in
`packages/core/src/settings/report-problem.ts` gives every id a closed format and drops anything else. The only text is
what the owner types in the sheet. The second destination is a private note in Dawwen, tagged `dogfood-capture`, which
may include the transcript (`dogfoodNoteDraft`). It needs a command that creates an item on the device, so it is not
built yet.
