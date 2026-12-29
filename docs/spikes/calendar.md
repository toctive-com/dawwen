# A calendar and a timeline for phones and the web, in Arabic (T4.5-07)

**Question.** Can a library give us the calendar of F4.5 Behavior 4 (day, 3 days, week and month; drag and resize; week start,
days off, Hijri date, prayer markers) and the timeline of Behavior 5, on iOS, Android, the web and the desktop, in Arabic and
English? Or do we build them?

**Result: no-go for the libraries, go for our own views.** No library passes. The two named in the task fail in Arabic in our app, or
lack what we need, and none of them has a timeline. A trial page built from React Native views alone did all of it on the web, in both
languages, with no new dependency. T4.5-09 and T4.5-10 build on it. Five rules follow:

1. **Days are a row of columns, and the row puts the first at the start side.** With the `direction` of our root (RTL.md) Saturday
   is on the right in Arabic by itself. Nothing may turn the row around again: the libraries that "support RTL" do exactly that.
2. **Place things by `start` and `end`, never `left` and `right`.** A bar of the timeline is `start: 10.71%`, and a block is
   `start: 2, end: 2` in its day column.
3. **A drag is measured from left to right on every screen.** Turn the distance into days with `towardsEnd(direction)` from
   `@dawwen/ui` (`daysMoved` in `apps/mobile/src/time-grid.ts`). Do not mirror the moving block itself.
4. **Each drag also has actions** for screen readers and keyboards (WCAG 2.5.7): "one day later", "one day earlier". The trial page
   has them on each block; T4.5-09 adds the menu "انقل إلى…" and the keys.
5. **A title takes the side of its own language**, also inside a block: `textAlignOf(directionOfText(title), direction)`.

## How

On 2026-12-29 we read the source of each package on npm, its licence, its releases and its open issues, and measured its size with
esbuild (minified, then gzip; React, React Native, Reanimated and Gesture Handler left out, because we have them). The two named
libraries ran for a day in a page of the Expo web app (Expo SDK 58, React Native 0.88.2, react-native-web 0.21.4, Chrome on
Linux, window 1300 wide), in Arabic and in English, with the week of Saturday 26 December 2026 and `weekStartsOn` = Saturday. They
were not committed. Then we built `/dev/calendar` from our own views, measured its positions with a script, and dragged its blocks
with mouse events.

## Results

### The libraries

| | `react-native-big-calendar` 4.19.0 | `@howljs/calendar-kit` 2.5.6 | `react-native-calendars` 1.1314.0 (Wix) |
|---|---|---|---|
| Licence, and its dependencies (`pnpm check:licences`) | MIT, passes | MIT, passes | MIT |
| Advisories (`pnpm audit --prod`) | none | none | not checked |
| Last release; last change of the repository | 1 Nov 2025 (5.0 beta since Sep 2025); Nov 2026 | 10 Oct 2025; 10 Oct 2025 | 29 Jan 2026; Dec 2026 |
| Open issues | 100 | 48 | 147 |
| Size, gzip | 16 KB (with dayjs) | 79 KB (with luxon, rrule) | not measured; brings `recyclerlistview`, `lodash`, `xdate` |
| Views | day, 3 days, week, month, schedule | day to 7 days; **no month** | month, agenda, timeline of days |
| Drag and resize | **none** | yes | none in the timeline |
| Right to left | a prop `isRTL` that reverses the row | **`const isRTL = false` with "TODO: Implement RTL"**; issue #52 "Calendar looks blank in RTL mode", open since 2023 | `I18nManager.isRTL`, read once when the module loads: breaks rule 1 of RTL.md |
| Web | yes (react-native-web) | yes | not tried |
| Timeline of projects | no | no | no |

**big-calendar in Arabic.** With `isRTL`, the row is reversed twice, by the library and by our root: Saturday stood on the left
(139 of 1300), Friday on the right (1211). Without `isRTL` the week was right (Saturday at 1161, Friday at 89, the hours on the right)
and the month too. But a swipe to the next week then goes the wrong way (it decides by `isRTL`), the names of the days come from the
global locale of dayjs (they stayed "Sat", "Sun" with `locale="ar"`), there is no Hijri line, no marker other than "now", and no drag.
We would build drag, resize, the header, the markers and the swipe ourselves: most of the work.

**calendar-kit in Arabic.** The page stayed white: the days were drawn at x = −127,750, out of the window. In English it showed
the week. It reverses nothing, so its horizontal list starts at the wrong end, which RTL.md rule 3 describes. It also allows
only 7 days, has no month, and draws its views as the native host view `RCTView` by name.

**Libraries only for the web** (FullCalendar, `react-big-calendar`, `react-calendar-timeline`) need `react-dom`. They would give a
second calendar for the phones, and ADR-01 has one interface.

### Our own views (`/dev/calendar`)

A week with Friday and Saturday off, the Hijri day under each date (from `format.hijriDayOfMonth`, as in the date picker), three
blocks, and a timeline of two projects over 28 days. Measured in Chrome (left and right edges, window 1300 wide):

| What | Arabic | English |
|---|---|---|
| Saturday 26 | 1065–1240, on the right | 60–235, on the left |
| Friday 1 January | 12–187 | 1113–1288 |
| Hours | on the right | on the left |
| Bar "فرع المعادي", 29 Dec–12 Jan (`start: 10.71%`, `width: 53.57%`) | 468–1151 | 149–832 |
| Bar "New menu", starts before the axis | ends at 1288, the start side | starts at 12, the start side |
| Drag of a block 350 points to the left and 48 down | 2 days later and 1 hour later (Saturday 9:00 → Monday 10:00) | 2 days earlier, out of the week |
| An English title in a block | starts on the left | starts on the left |
| Errors in the console | none | none |

The drag used `PanResponder` of React Native, which works with a mouse and on phones without a new library. The gesture libraries
are about 200 KB in a browser, so the list loads them only when needed (`packages/ui/src/components/swipe.tsx`); the calendar may use
them only as a part that loads later, so that the first page stays under its 700 KB (06-quality §5).

**What we can take over.** `packages/ui` already has the weeks of a month with the week start (`monthWeeks`, `startOfWeek`, D-036),
days off and the Hijri day in its date picker, and `@dawwen/i18n` names the days and months in both languages. `core` has prayer
times (F5.6). A library would bring a second date library (dayjs or luxon) and a second idea of the week.

## Decision

Build the calendar and the timeline from our own views. T4.5-09 and T4.5-10 start from `apps/mobile/src/time-grid.ts` and move what
they keep into `packages/ui`. They plan for what we did not need to try here: overlapping blocks side by side, resizing, the all-day
lane, the month with blocks, and the long lists of 06-quality.

## Not tried

- **Phones.** Positions with `start` and `end`, and the drag, are measured only on the web. Phones do not always treat `left` and
  `right` as the web does (RTL.md rule 5), which is one more reason for rule 2. Before T4.5-09 is done: the trial page on an
  Android emulator and an iPhone simulator, as with RTL.md and SPIKE-16.
- **A real phone.** Scrolling a week with many blocks on the owner's mid-range Android (≥ 55 fps, 06-quality §5), and on the
  iPhone, whether a horizontal drag near the right edge in Arabic fights the swipe back of the system. Owner work, with T4.5-13.
- **Safari, Firefox and the desktop app.**
- **calendar-kit with `isRTL` set by hand**: it is not a prop; we would have to change the library.
