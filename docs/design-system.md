# Design system

`packages/ui` is the source of the design of every screen. This page grows with feature F0.2.

## Typeface

The app uses IBM Plex Sans Arabic and IBM Plex Sans (D-060) in the weights 400, 500, 600 and 700.

```tsx
const script = scriptOf(text, direction === 'rtl' ? 'arabic' : 'latin');
const style = fontStyle({ script, size: 17, weight: 'medium', web: Platform.OS === 'web' });
```

- A text with at least one Arabic letter or Arabic-Indic digit uses the Arabic font, also for its Latin words and Western
  digits. Other text with letters uses the Latin font. A text without letters, such as an amount or a time, uses the font
  of the interface language.
- Line height is 1.65 × the size for Arabic and 1.4 × for Latin; the files ask for 1.5 and 1.3. The marks of everyday text
  fit. Some words with all their marks reach out of the line: «ٱللَّٰهِ» by 0.15 × the size above it, «جٍ» by 0.3 × below it.
  So never cut a text at the edge of its line: leave room around it in a box with `overflow: 'hidden'`.
- Arabic is never smaller than 15.
- Never add letter spacing or italics to text that may be Arabic: spacing breaks the joined letters, and the typeface has
  no Arabic italic.

| Platform | Files | Where |
|---|---|---|
| Web and desktop | WOFF2 of IBM, served by the app itself | `apps/mobile/public/fonts` |
| Android and iOS | TTF in `@expo-google-fonts/*`, built into the app | `expo-font` in `apps/mobile/app.config.ts` |

The releases differ (Arabic 1.005 on the web and 1.101 on phones, Latin 3.006 and 3.201), but the heights of their lines
and marks are the same.

A browser shows text in a system font until the files arrive, and downloads only the weights that a page uses. A new
weight or file on Android and iOS needs a new build.

**To check a change**, open `/dev/typography` in a development build. It shows Egyptian text, marks, both kinds of digits and
mixed directions; the coloured boxes are the lines, and no mark may be cut (reaching out of a box is fine). Checked in Chrome. Not checked yet on Android
and iOS.

**Licence.** The fonts are © IBM Corp. under the SIL Open Font License 1.1
([text](../apps/mobile/public/fonts/OFL.txt)), not the AGPL. "Plex" is a reserved name: a changed file may not use it, so do
not subset or edit the files. To update them, copy the files again from `@ibm/plex-sans-arabic`
(`fonts/complete/woff2`) and `@ibm/plex-sans` (`fonts/split/woff2`, `Latin1`).

## Right to left

Everything must work in both directions, and the direction can change while the app runs. How it works on each platform is in
[the trial](spikes/RTL.md).

**Layout.** Write `start` and `end`, never `left` and `right`: `marginStart`, `paddingEnd`, `borderTopStartRadius`, `start: 0`.
The lint rule `dawwen/logical-styles` refuses the others. When something really must stay on its side, such as the time line of a
recording, disable the rule for that line and say why. `flexDirection: 'row'` turns around by itself.

| You need | Use |
|---|---|
| The direction of the interface | `useDirection()`. Never `I18nManager`: it has the one of the phone |
| The side of a text | `<Text>` chooses it, with `isContent` for a text of the user. Never write `left` or `right` yourself: phones turn them around in a text, but not in an input |
| A movement or a swipe | `x * towardsEnd(direction)`: more than 0 is towards the end |
| The text or placeholder of an input of your own | `contentStyle(text, fallback)`: it starts where its own language starts. For an empty input, pass the placeholder |
| An input of several paragraphs with text | No `writingDirection` and no `textAlign`: the system gives each paragraph its own direction ([spikes/bidi-editor.md](spikes/bidi-editor.md)) |
| The lines of an item body, with checklist rows | `bodySegments(body)` of `@dawwen/core`, and `lineDirections(bodyLines(body), 'ltr')` of `@dawwen/i18n`: a checklist line takes the direction of its label |
| A name, time, amount or number inside a sentence | `<Bidi>{name}</Bidi>`, or `isolate(name)` for `t()` and on the server |
| An icon | `<Icon name="arrow-left" />`: it turns around by itself |
| A horizontal list | `<HorizontalList>`. A list of your own needs `key={direction}`, or it stays at the wrong end after a change |

**Wide windows.** The width of the window decides and never the kind of device: an iPad beside another app can be as narrow as a
phone, and a phone on its side is `medium`.

| `useWindowClass()` | From | `useNavigationPlace()` | A list and its detail |
|---|---|---|---|
| `compact` | 0 | `bottom`: a tab bar | One of them. The detail opens over the list |
| `medium` | 600 | `rail`: a narrow bar at the start | Side by side |
| `expanded` | 1024 | `sidebar` | Side by side |

Put `<ListDetail>` in the `_layout` of a section, with the navigator as `detail` and a route for the chosen thing;
`apps/mobile/app/dev/layout` is an example. The list and the detail then stay mounted when the class changes, so a draft and the place in
the list stay too. Three things to know:

- Find out with `useSegments()` whether something is chosen, not with the parameters: they can stay after going back.
- From the list use `router.push()`, but `router.replace()` when a detail is open already. One step back then leads to the list.
- Do not put a component in another place of the tree for another class: it would start again, and a recording would stop.

`<Pane>` keeps long texts from getting too wide. To look at it, run `pnpm dev`, open `/dev/layout` and change the window.

**Texts of the user.** The first letter decides, so "عندي meeting" goes from right to left and "Meeting مع حسن" from left to right.
Digits and signs do not count. A text with several lines has one direction. A text without letters takes the `fallback`: the language of the item, or else the interface.

**Values in a sentence.** Without `isolate()`, "مع Ahmed 3:30" is one English part after "مع", so a reader from the right meets the time before the name. Wrap every value that
goes into a message. It also keeps `+20 10 1234` in its order.
For text the code did not assemble itself, such as a model's answer, `isolateRuns(text, 'rtl')` isolates the Latin and
digit runs inside Arabic (`'ltr'`: the Arabic runs inside English) and leaves isolated parts alone. A number that
starts with a sign or a zero keeps its space-separated groups together (`+20 10 1234`, `010 1234 5678`); other numbers
never join across a space;
`stripBidiControls()` first removes any ordering mark that text brought with it.

**Icons.** `<Icon>` turns the ones that point along the line. The list is `MIRRORED_ICONS` in `packages/ui/src/icons/mirror.ts`.

| Turns around | Stays |
|---|---|
| Arrows and chevrons to the left and right, also in pairs or at a line | Arrows and chevrons up and down |
| Undo, redo, reply, forward, send | Play, pause and the other buttons for sound: time in a recording goes from left to right |
| Indentation, the alignment of text, a panel at the side, sign in and sign out | Things: clock, microphone, search, basket |
| | Marks: ✓, ✕, warning, more |
| | Numbers and logos |

To add one that points along the line, add its Lucide name to the list too.

## Components

Screens use the components of `packages/ui`, not `Text`, `TextInput` and `Pressable` of React Native: these know nothing
about the font, the theme and the direction. `pnpm gallery` shows all of them in a browser (see "The gallery"), and `/dev/components` in a
development build shows them on a phone.

| Component | Remember |
|---|---|
| `Text` | `variant` and `color` are names of tokens. `isContent` for everything that a user wrote. `isHeading` for headings: screen readers jump between them |
| `Button` | One `primary` per screen; `danger` deletes something. The label is a verb. `isBusy` ignores more presses |
| `IconButton` | Needs a `label`: nobody sees it, but screen readers say it |
| `TextField`, `TextArea` | The label is always visible. `error` replaces `hint` and says how to fix it; screen readers say it at once. `direction="ltr"` for addresses, links and codes. Each paragraph of a `TextArea` takes the direction of its own text, in browsers too (`unicode-bidi: plaintext`). `onSelectionChange` gives the caret as offsets in the text |
| `Chip`, `Badge` | A chip is a choice (`isSelected`), a tag that can be taken away (`onRemove`), a value that opens its choices in a `MenuPanel` (`opens`, such as the status of an item), or a value that only shows (`isStatic`). `readerLabel` says what the value is ("Status: To do"); `isSmall` makes the chips of a row 32 high, with a target of 48. A badge only shows a state or a number |
| `Checkbox` | The round box before a task. Its `label` says what pressing does, with the name of the thing ("Complete “Call the supplier”") |
| `StatusButton` | A small state that opens its details, such as the sync indicator. The label says the state; `tone` colours only the icon. `opens` (also on `WorkspacePill`) says that it opens a panel and whether it is open |
| `Avatar` | Two initials. Screen readers skip it, unless it `isAlone` without the name next to it |
| `ListItem` | `startAction` and `endAction` belong to a swipe from the start or the end, so they mean the same in both languages. Screen readers on phones offer them by name. A keyboard cannot swipe, and nobody expects it with a mouse: give the same actions in a menu or on the next page. Its `leading` and `trailing` keep no state, because the row mounts again when the swipe has loaded. `menu` gives the row a menu of its actions: a long press, a right click or the context-menu key opens it, and screen readers have it among their actions; `onOpen` gets the place for a `MenuPanel`. A row that folds the rows below it, such as a group, passes `isExpanded`, which screen readers announce |
| `HorizontalList` | For a few things side by side. It starts again when the direction changes |
| `Dialog` | Only for a question that needs an answer now. Back, Esc and a press next to it call `onClose`, so that must be the harmless answer |
| `Sheet` | Everything else that opens over a page. `footer` stays visible below long content. `isCentred` puts it in the middle, at most 560 wide, for writing on a tablet or a computer (D-100) |
| `containFocus`, `rememberFocus` | For a screen that covers the page in a browser without being a `Window`, such as the item sheet: Tab stays inside it, and the focus goes back to what opened it when it closes. A `Window` does this by itself |
| `useToast()` | `show()` a short message. See below |
| `Skeleton`, `EmptyState` | While something loads: put `aria-busy` on the list. When there is nothing: say what to do next |
| `Tabs` | Parts of one page. The children are the part that shows. The bar at the bottom of the app is navigation and not this |
| `SegmentedControl` | One of two to four short choices, such as "Day" and "Week". It changes something at once |
| `Menu` | A button with a few actions. It opens towards the side with more space. The one that deletes is last, with `isDanger` |
| `MenuPanel` | The list of a menu without its button, for a chip with `opens` and for the menu of a row. `groups` stand one under the other with a `title`; a group with a `choice` (`one` or `many`) holds values, and `isChecked` marks the chosen ones with a check that screen readers say |
| `Popover` | A small panel at the button that opened it, on web and desktop, such as the workspace switcher; a phone opens a `Sheet` instead. Give it the `anchor` from `measureInWindow()`. It opens towards the side with more space and closes like a `Menu`, which is built on it |
| `WorkspacePill` | Which business something belongs to. It always has the icon and the name. `WorkspaceBadge` is the icon on the colour at the start of a row; screen readers skip it, so the name must stand next to it |
| `WorkspaceColorPicker`, `WorkspaceIconPicker` | The colour and the icon of a business, as named radio choices: the colour is never the only signal |
| `RadioList` | One of a list of rows, with a check mark, such as the workspace switcher. Import it from `@dawwen/ui/radio-list`: it is not in the index, so the first web route does not carry it. Up and down move, Enter or the space bar chooses |
| `PriorityIcon`, `StatusIcon` | They need a `label`, or `null` when the same words stand next to them |
| `LevelGrid` | A level for each of a row of things, such as the energy of each hour (Settings → Workday & energy). Each cell is a button named by what it shows, its `title` and its `level` in words (no label of its own, so the name matches the text, WCAG 2.5.3); `strength` only sets the look, from filled (`strong`) to a dashed edge (`none`). The cells run in the reading direction and wrap |
| `ProgressRing` | From 0 to 1. It fills like a clock, so in the same way in both languages |
| `DateTimePicker` | A month of days: the Gregorian day, and the Hijri day under it. Pass `format` from `createFormat()` of the reader (language, digits, 12 or 24 hours) and `today`. The week starts on `time_prefs.week_start`, Saturday by default in every language (D-036). `weekendDays` from `effectiveWorkWeek()` are only shaded and said, and can be chosen like any day; none by default (D-097). `min` and `max` limit the days. With `time` and `onChangeTime` it also asks for a `WallTime` such as `15:30`, with ص and م on a 12 hour clock. Turning the wall time into a moment is the job of `core/time` |
| `TimePicker` | The time part of `DateTimePicker` alone, for a time without a day such as `planning_prefs.brief_time`: the same spinners, the same `format` and `timeLabels`, and `minuteStep` (5 by default). It gives a `WallTime` such as `08:05` |
| `CalendarBlock`, `CalendarDayButton` | The pressed parts of the calendar view (F4.5, T4.5-09; `apps/mobile/src/calendar`). `CalendarBlock` is an entry: a block of the time grid, or a chip of the all-day lane and a month cell with `isCompact`. `kind` gives its look (an event, a task of the day, a due, an event of another calendar), the title takes the side of its own language, and `label` says what and when. A tap is `onPress`; a long press, a right click, the context-menu key or Shift+F10 call `onOpenMenu` with a place for a `MenuPanel`. `actions` are the moves a drag makes, offered to screen readers by name (WCAG 2.5.7), and `onKey` gets the keys of a focused block in a browser; its `ref` can `focus()` the block, which the calendar does when a key has moved it under another day. The drag itself, measured from left to right, is the app's. `CalendarDayButton` is the head of a day and "+N": its `label` says the whole day |
| `DateField`, `DateChip`, `DateEditor` | The date of an item (F2.4 Behavior 6). The chip shows `dateChipText()` of `@dawwen/i18n`: the date first, then how it was said («الجمعة، 15 يناير · آخر الأسبوع») or «بكرة» for a near day, and the Hijri date under it as `secondary` when the reader turned it on. It opens a `Sheet` on a phone and a `Popover` at the chip in a wider window (D-100), with the quick chips of `core/time` `quickDates()` (labels from `quickDateLabel()`), a `DateTimePicker` that follows `week_start` and the reader's digits, and "Add time". Nothing is saved before "Done"; Back, Esc and ✕ keep the old date, and "Clear" takes it away. `onChange` also gives the quick chip that was pressed (several can land on the same day, so it is the pressed one, and a day or time changed by hand drops it). Store its key and pass it back as `quickKey`; show its label as the chip's `relative` only while `currentQuick()` finds it in the chips resolved at render time, so a «بكرة» saved yesterday becomes today's word. Words: `dateFieldTexts()` |
| `Icon` | Screen readers skip it, so say its meaning in words next to it |
| `RecordButton` | From `@dawwen/ui/capture`, like the other capture parts: screens that do not record do not load them. It shows `state` (`idle`, `holding`, `recording`, `locked`) and reports presses; the screen records. The press shows and `onHaptic('press')` runs as the finger lands, before `onPressIn`, with no delay or animation between (the 150 ms of the NFR). `onRelease` says whether it was a `tap` or a `hold` (from 250 ms). A screen reader's activation has no finger and calls `onToggle`: toggle semantics, "on" while it records. Phones pass their haptics to `onHaptic`; browsers vibrate where they can |
| `Waveform` | The live level, from 0 to 1 (`levelOfDecibels()` turns a meter in dBFS into one). Time goes from left to right in both languages, so it does not turn around. Screen readers hear only its `label` |
| `RecordingTimer` | `1:05` in the reader's digits, from left to right in both languages. It never speaks by itself. From 25 minutes it is a warning, with an icon; the words of the warning are the screen's |
| `CaptureStatusBadge` | The state of a capture on its way: `local`, `uploading`, `processing`, `filed`, `needs_review`, `failed`. Each has its own icon; the words come from the screen, such as "بيترفع 40%" |
| `BriefPlayer` | From `@dawwen/ui/brief`: only the brief screen loads it. It shows the morning brief (F5.2) and reports presses; the screen plays the audio (`expo-audio`) and decides where it goes with `briefTimeline` of `@dawwen/core`. Each part is a button named by its title and time, followed by its text; the sentence being read is lit and its part is `aria-current`. The transcript takes `transcriptDirection`, the language of the brief, not of the interface. Like the time of a recording, the bar, the times and the buttons of sound stay from left to right in both languages. Without audio (`hasAudio`) only the transcript, a `notice` and «رد» show |

Everything that can be pressed is at least 48 high. The components know no language: pass texts from `t()`.

**The keyboard.** Tab reaches `Tabs` and `SegmentedControl` once, and the arrows, Home and End move inside them. Left and right follow what
the eye sees. In a `Menu`, up and down do it. In a `DateTimePicker`, Tab reaches the chosen day; the arrows move by a day or a week,
Home and End go to the ends of the week, Page Up and Page Down to the month before and after (with Shift: the year), and Enter or
the space bar chooses. Up and down change the hour and the minutes.

**Shortcuts.** Screens register them in the shortcut registry (T4.7-15), which compares keys with `matchesKeys()`. Until it exists, the
workspace switch `Mod+0…9` (F4.1) listens in `apps/mobile/src/workspaces/switch-keys.ts`, whose `SWITCH_KEYS` the registry adopts, and the keys of the open item (`1`–`4`, `s`, `t`, Esc; F4.2) listen in `apps/mobile/src/items/item-keys.ts`, whose `ITEM_KEYS` it adopts too. A shortcut names a place on the
keyboard, such as `KeyK`, so it works in the Arabic layout too. While somebody writes, only Escape and shortcuts with Ctrl or Cmd
work; `whileWriting` changes that, for example for undo. `isKeptByBrowsers()` tells which keys a web page cannot have. That list comes from the
source of Chromium ([`accelerator_table.cc`](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/accelerator_table.cc): the keys of
the commands in `kReservedCommandIds`; for the Mac also `global_keyboard_shortcuts_mac.mm` and the main menu) and
[Firefox](https://github.com/mozilla-firefox/firefox/blob/main/browser/base/content/browser-sets.inc.xhtml) (`reserved="true"`), read on
2026-12-20. Safari publishes none, so try new shortcuts there.

**Toasts.** One at a time, and a newer one replaces it. It stays for 8 seconds, waits while somebody points at it, touches it or uses the
keyboard in it, and then starts again. With VoiceOver or TalkBack it stays until it is closed or the page changes. Browsers do not
tell that a screen reader runs, so there it goes away. For that reason, everything in a toast must also be somewhere else. Name an
action by what it does; "Undo" is only for things that destroy nothing. A page with something at the bottom keeps it free with
`useToastInset(height)`. A toast is under an open dialog or sheet, so close that first.

**The ring of the keyboard.** The app draws it around everything that has the focus, in the colour `focus`. Where something cuts off
what is outside, such as in a row or a tab, add `FOCUS_INSIDE` to the style.

**Large letters.** People make the letters of the phone twice as large. So give a box with text a `minHeight` and no `height`, let
rows wrap, and let text go on in the next line. Cut it with `numberOfLines` only when it is complete somewhere else. Icons keep their size.

**Motion.** `useReducedMotion()` tells that the user does not want movement. Pass it to `motionDuration()`. The choice in
Settings → Accessibility & feedback (`isMotionReduced` of `ThemeProvider`) wins over the device's; unset, the device decides.

**Text size.** Settings → Accessibility & feedback multiplies every text by `Theme.textScale` (1, 1.15, 1.3 or 1.5), on top of
the font scale of the device. `Text` and `TextField` apply it; a component that sizes text itself passes it to `textStyle()`.

**A new icon** is one import in `packages/ui/src/icons/interface-icons.ts`. Import the file of the icon, never the index of
Lucide: it would bring all of them into the app. Lucide is under the ISC licence.

**Tests.** `packages/ui/test` runs the components as in a browser, and `apps/mobile/test/components.test.tsx` as on a phone.

### The gallery

`pnpm gallery` opens Storybook on port 6006. The toolbar changes the language, the theme and the width: compact, medium and expanded. The stories
are in `packages/ui/stories`. Add one for each new component, with texts in both languages.

`pnpm test:gallery` compares each story with its picture in `packages/ui/stories/pictures`, in Arabic and English, light and dark, 390 wide. It
also looks for accessibility errors with axe (the rules of WCAG 2.2 A and AA). CI does the same. Two tags change what it does:

- `all-widths`: also 720 and 1024 wide, for what depends on the width of the window.
- `press-first`: presses the first button before the picture, for example to open a menu.

It needs the browser of Playwright once: `pnpm --filter @dawwen/ui exec playwright install --only-shell chromium`.

When a component changes on purpose, make new pictures with `pnpm test:gallery -- --update-snapshots=changed`, **look at each of them** and commit them
with the change. The pictures come from Linux: on macOS and Windows letters look a little different, so there take them from the results of CI. When CI finds a
difference, the artifact `gallery` of the run has the old picture, the new one and what differs.

## Tokens

Colours, spaces, corners, text sizes, shadows and durations are in `packages/ui/src/tokens.ts`. A screen uses their names
and has no values of its own.

```tsx
const colors = COLORS.light;
<Text style={[textStyle('body', script, web), { color: colors.text, padding: SPACING.lg }]}>
```

The same values are CSS variables in `apps/mobile/public/tokens.css` (`--color-text`, `--space-lg`,
`--text-body-arabic-size`). There the system chooses the theme, and `data-theme="light"` or `"dark"` on `<html>` overrides
it. A component of the app uses `useTheme()` instead.

| Colours | Use |
|---|---|
| `background`, `surface`, `raised` | The page; cards and fields; sheets, dialogs and toasts |
| `text`, `muted` | Text, and less important text |
| `accent`, `danger`, `warning`, `success` | Text, icons or the fill of a button; text on the fill uses `onAccent` and so on |
| `control`, `focus` | The edge of a field; the ring of the keyboard focus |
| `border` | Decoration only: it is too faint to carry a meaning |

- There are four themes: light, dark, and each with high contrast. A test checks every text colour on every background:
  at least 4.5:1, and 7:1 with high contrast. Edges have at least 3:1 and 4.5:1.
- Never show a meaning by colour alone: add an icon or a label.
- Arabic text is 1 larger than Latin, and captions 2, because its letters look smaller.
- Take durations from `motionDuration(speed, isReduced)`. Without motion they are 0.
- An animation that never ends is CSS in a browser (see `Skeleton`). `Animated` renders with React on every frame there, and a part of the page that loads late then never appears.

### Themes

```tsx
const { colors, isDark } = useTheme();
const { accent, onAccent } = useAccent();
```

- `useTheme()` gives the colours of the moment. Never read `COLORS.light` in a screen.
- `useAccent()` gives the colour of the business inside `<WorkspaceColorProvider color={workspace.color}>`, and the colour of
  the app elsewhere.
- The setting is `light`, `dark` or `system` (the default): `useThemeSetting()` in `apps/mobile/src/theme.tsx`. High contrast
  follows the device unless Settings → Accessibility & feedback turns it on or off on this device (T0.9-14).
- Text size, motion, high contrast, haptics and earcons are choices of each device, never synced: `useAccessibilitySetting()`
  in `apps/mobile/src/accessibility/provider.tsx`, kept in `localStorage` (`dawwen.accessibility`) or, on a phone, in a file
  of the app read before the first paint. The capture screens take `onHaptic` of `RecordButton` from `useCaptureHaptic()`.
  Spoken confirmations are the account's: `capture_prefs.spoken_confirmations`.
- The browser and the desktop app remember the setting on the device. `public/first-paint.js` reads it before the first paint, so
  nothing flashes. A phone forgets it when the app closes. `user_settings.theme` takes over on every device once settings are
  synced (T0.5-07).

### Colours of the businesses

Each workspace has one of 12 colours and one of 25 icons. The database holds the name (`workspaceColorSchema` and
`workspaceIconSchema` in `packages/core`), never a hex value.

```tsx
const color = WORKSPACE_COLORS[theme][workspace.color];
<Text style={{ backgroundColor: color, color: textOn(color) }}>
```

- They work as a fill and as text on every background of their theme. In CSS they are `--workspace-blue` and
  `--on-workspace-blue`.
- Many people cannot tell some of them apart, so always show the icon or the name of the business too.
- The icon names are from [Lucide](https://lucide.dev). `<Icon name={workspace.icon} />` draws them.
- A new name needs a database migration.

**To change a token**, edit `tokens.ts` and run `pnpm design-tokens`. A test fails when the CSS file is old. Open
`/dev/tokens` in a development build to see all themes.
