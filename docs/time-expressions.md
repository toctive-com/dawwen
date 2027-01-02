# Egyptian time expressions

The reference for every date and time phrase the resolver understands ([E2 F2.4](plan/features/E2-understanding.md#f24-egyptian-datetime-expression-resolution),
[03-ai §5.4](plan/03-ai.md)): the Arabic, English and Franco forms, what each one resolves to under the default
settings, the rules and edge cases behind it, and the function that decides it. What the owner reads about the same
phrases is in [Saying dates and times](help/en/dates-and-times.md).

This page follows the code in `packages/core/src/time` and the §5.4.2 fixtures in
`packages/core/src/time/fixtures/f2_4_rows.json`. Where the code and the F2.4 table disagree, the page describes the
code and lists the difference under [Gaps between code and spec](#gaps-between-code-and-spec).

## From a phrase to a date

```text
capture text
  → extract.items (model)          WhenSpec v1: lexical facts only, no arithmetic        03-ai §5.4.1
  → deterministic triggers          invalid spec, lexicon coverage miss, ambiguity        when-triggers.ts, date-lexicon.ts
      → extract.datetime (model)    re-parses the phrase only when a trigger fires        T2.4-09
  → resolveEgyptianExpression()     WhenSpec + ResolveContext → Resolution                resolve.ts
  → F2.9 asks                       ambiguity, or a spec the resolver cannot do
```

- The **model** writes the `WhenSpec` (`when-spec.ts`): which words were said (`anchor`, `weekday`, `qualifier`,
  `part_of_day`, `offset`, …). It never decides the date.
- The **date lexicon** (`DATE_LEXICON` in `packages/i18n/src/egyptian/date-lexicon.ts`, read by `createDateScanner` in
  `core/time/date-lexicon.ts`) knows the words in Arabic, English-inside-Arabic and Franco. It does not resolve
  anything: it tells whether the spec accounts for every date word of its `raw` and whether a quote holds a date outside
  every `raw` (trigger 2 of 03-ai §5.4.3). A form listed below as "known" is one the lexicon checks; the model is asked
  to write the same facts for it.
- The **spoken-time parser** (`parseSpokenTime`, `spoken-time.ts`) re-reads `raw` for a clock time and wins over the
  model's `time` field. It reads Arabic, Franco and English hour and minute words by itself.
- The **resolver** (`resolveEgyptianExpression`, `resolve.ts`) is pure and offline: `now`, the zone, the settings,
  the prayer times and the calendar come in through `ResolveContext` (`context.ts`). The same call runs on the server,
  in the quick-capture preview (F1.3), in the date editor's quick chips (`quick-dates.ts`) and in agent tools.

`resolveEgyptianExpression` dispatches in this order:

| Spec | Function | File |
| --- | --- | --- |
| `anchor: 'now'` | `fromNow` (R04) | `resolve.ts` |
| `anchor: 'hijri_event'` | `resolveHijriEvent` (R16, with R02/R17 parts) | `calendar-events.ts` |
| `recurrence` set | `resolveRecurrenceSpec` (R15) | `rrule.ts` |
| a day anchor (`today`, `tomorrow`, `day_after_tomorrow`, `yesterday`, `weekday`, `week`, `month`, `date`), a range with an end, or a part of the day without a clock time | `resolveRelative` (R01, R02, R05–R14, R17, R19) | `relative.ts`, `parts-of-day.ts`, `absolute-date.ts` |
| `anchor: 'none'` with a clock time | `fromClock` (R03) | `resolve.ts`, `spoken-time.ts` |
| `fuzzy` set | `fuzzy` (R20) | `resolve.ts` |
| anything else | `{ ok: false, reason: 'not_implemented' }` | |

`role: 'log'` (a time log, F6.5) goes through the same rules but leans back, and `capLog` never lets it end after
`now`.

## The context and its defaults

Every rule reads its settings from `ctx.time_prefs` (group `time_prefs`, `packages/core/src/settings/groups.ts`) and
the work week from `ctx.work_week`, which `effectiveWorkWeek` (`settings/work-week.ts`) builds from the user's settings
and the item's workspace override.

| Setting | Default | Decision | Used by |
| --- | --- | --- | --- |
| `zone` | `Africa/Cairo` (workspace zone, else the user's) | F2.4 B5 | every rule; IANA tzdata, never fixed offsets |
| `week_start` | 6 (Saturday); the settings offer Saturday, Sunday, Monday | D-036 | R08–R10, R14, R15 (`WKST`) |
| `work_days` | all seven days (0 = Sunday … 6 = Saturday) | D-097 | R08–R10, R21 «بعد الإجازة», postpone (`workday.ts`) |
| `work_hours` | 09:00–21:00 every day; an end before the start ends the next day | D-097 | R05, R09 |
| workspace `work_days` / `work_hours` | null (follows the user) | D-097 | replaces the user's for items filed in that workspace |
| `day_rollover` | `fajr` (`midnight` optional) | D-037, D-114 | R01 only |
| `bare_hour_policy` | `waking_window` (`ask` optional) | F2.4 R03 | R03, R14 clock ranges, R15 clock times |
| `week_end_convention` | `last_workday` (the only value) | D-098 | R08, R09 |
| `month_end_convention` | `calendar` (the only value) | | R11 |
| `prayer_method` | `egyptian` (`adhan`, Egyptian General Authority of Survey) | 02 §7.3 | R02, R17 through `ctx.prayer_times` |
| `ctx.calendar` | `core/calendar` over `calendar_overrides`; a `source='user'` row wins | D-041, 02 §2.7 | R16, R17 (is it Ramadan?), R21 |

What the D-097/D-098 work week means in practice:

- With the default every day is a workday, so no date is special and «آخر الأسبوع» is Friday, the last day of the
  Saturday-start week.
- `effectiveWorkWeek(...).last_work_day` is the last **work** day in week order. A workspace with `work_days` Sun–Thu
  gets Thursday; a week with gaps (say Saturday, Monday and Wednesday off) gets the last day that is left.
- `weekend_days` is derived (the days not in `work_days`) and stored nowhere.
- A workspace that sets only `work_days` keeps the user's hours on its extra days; one that sets `work_hours` uses its
  own.
- The Jumu'ah block of the planner comes from D-038, not from the work week; the resolver does not skip Friday.

## The reference table

Columns: **Arabic** is the Egyptian form (the lexicon also folds the usual spelling variants: ة/ه, أ/ا, ى/ي);
**Franco / English** are the forms the lexicon knows besides Arabic; **Resolves to** assumes the defaults above.
Times in examples are Cairo local time.

### Days (R01, R04)

| Rule | Arabic | Franco / English | WhenSpec | Resolves to | Rules and edge cases | Function |
| --- | --- | --- | --- | --- | --- | --- |
| R01 | النهارده، إنهارده | naharda, ennaharda, elnaharda, enharda, nharda, el naharda · today | `anchor: 'today'` | the user-day, `due_date`, precision `day` | Before the rollover (after midnight, before Fajr with `fajr`), a date-only «النهارده» is the user-day still running: `due_at` = the next Fajr, `rollover_applied: true` (D-114). With a time («النهارده الساعة 11» at 01:30) it is the next time the clock shows it, on the calendar date. With `midnight` the calendar date. | `dayWordPoint`, `userDayAt` |
| R01 | بكرة | bokra, bukra, bokrah, bkra, bokraa · tomorrow, tmrw, tmw | `anchor: 'tomorrow'` | user-day + 1 | Said Wed 01:30 with Fajr at 04:50, «بكرة» is Wednesday (the day after the night), `rollover_applied: true`; with `midnight` it is Thursday. | `dayWordPoint` |
| R01 | بعد بكرة | ba3d bokra, ba3d bukra, b3d bokra, baad bokra · day after tomorrow | `anchor: 'day_after_tomorrow'` | user-day + 2 | Same rollover as «بكرة». | `dayWordPoint` |
| R01 | امبارح | the Franco lexicon's spellings of امبارح · yesterday | `anchor: 'yesterday'` | user-day − 1 | Mostly for time logs. «أول امبارح» (awel embare7) is `yesterday` with `offset.days: -1`. | `dayWordPoint` |
| R04 | كمان ساعتين، بعد نص ساعة، كمان ربع ساعة، بعد ساعة ونص، بعد يومين | kaman, sa3teen, nos sa3a, rob3 sa3a, telt sa3a, sa3a w nos, yomeen · in two hours, half an hour | `anchor: 'now'` + `offset` | `now` + offset, precision `exact` | Minutes and hours are elapsed time (two hours are two hours across a clock change); days, weeks and months keep the wall-clock time («بعد يومين» at 10:00 is 10:00). No part of the day, clock time or relation may go with it. | `fromNow` |

### Parts of the day and prayer anchors (R02, R05, R17)

Prayer times come from `ctx.prayer_times(date)` (`prayer.ts`, `adhan`, Egyptian method, the user's city). "+30" is
minutes after the adhan; a prayer-anchored instant is elapsed time from the adhan, so no clock change shifts it.

| Rule | Arabic | Franco / English | `part_of_day` | Resolves to | Window (for the explanation) |
| --- | --- | --- | --- | --- | --- |
| R02 | الصبح بدري، بدري الصبح، الفجرية | el sob7 badry, badry el sob7 · early morning | `early_morning` | Fajr | Fajr → 07:30 |
| R02 | الصبح، الصباح، صباحًا | el sob7, el sobh, sob7 · morning, this morning | `morning` | 09:00 | — |
| R02 | الضهر، صلاة الضهر، وقت الضهر | el dohr, el zohr · dhuhr, zuhr | `dhuhr` or `noon` | Dhuhr | — |
| R02 | بعد الضهر | ba3d el dohr · after dhuhr | `after_dhuhr` or `afternoon` | Dhuhr + 30 | Dhuhr → Asr |
| R02 | العصر | el 3asr · asr | `asr` | Asr | — |
| R02 | العصرية | el 3asreya · afternoon, this afternoon | `afternoon` (or `after_dhuhr`, `asr`, `after_asr`) | Dhuhr + 30 for `afternoon` | Dhuhr → Asr |
| R02 | بعد العصر | ba3d el 3asr · after asr | `after_asr` | Asr + 30 | Asr → Maghrib |
| R02 | المغرب | el maghreb · maghrib, sunset | `maghrib` | Maghrib | — |
| R02 | المسا، المساء | el masa · evening, this evening | `evening` | Maghrib | — |
| R02 | بعد المغرب | ba3d el maghreb · after maghrib | `after_maghrib` | Maghrib + 30 | Maghrib → Isha |
| R02 | العشا | el 3esha · isha | `isha` | Isha | — |
| R02 | بعد العشا | ba3d el 3esha · after isha | `after_isha` | Isha + 30 | Isha → 00:00 |
| R02 | بالليل، الليل، الليلة | bel leil · at night, tonight | `night` | 21:00 | — |
| R02 | آخر الليل، وش الصبح | akher el leil · late at night | `late_night` | 23:30 | — |
| R02 | نص الليل، منتصف الليل | nos el leil | `midnight` | 00:00 of the **next** date | — |
| R02 | بعد الفجر | ba3d el fagr · after fajr | `after_fajr` | Fajr + 30 | Fajr → sunrise |
| R02 | قبل الفجر، قبل الضهر، قبل العصر، قبل المغرب، قبل العشا | abl el fagr, 2abl el maghreb · before maghrib | `before_<prayer>` | as a deadline (`role: 'due'`): the adhan itself; as a reminder or a start: adhan − 30 | adhan − 30 → adhan |
| R02 | صلاة الجمعة | salat el gom3a · jumuah, friday prayer | `jumuah` | Friday Dhuhr | — |
| R02 | بعد صلاة الجمعة، (كل جمعة) بعد الصلاة | ba3d salat el gom3a · after jumuah | `after_jumuah` | Friday Dhuhr + 45 (the sermon first) | Dhuhr → Asr |
| R05 | آخر النهار، آخر اليوم، نهاية اليوم | akher el nahar, a5er el yom · end of the day, eod | `work_end` | the end of `work_hours` that day: **21:00** by default | — |
| R17 | السحور | el so7oor · suhoor | `suhoor` | Fajr − 60 | Fajr − 60 → Fajr |
| R17 | قبل الفطار | abl el fetar · before iftar | `before_iftar` | Maghrib − 60 | Maghrib − 60 → Maghrib |
| R17 | الفطار، الإفطار | el fetar · iftar | `iftar` | Maghrib | — |
| R17 | بعد الفطار | ba3d el fetar · after iftar | `after_iftar` | Maghrib + 45 | Maghrib → Isha |
| R17 | التراويح | el tarawee7 · taraweeh | `taraweeh` | Isha | Isha → Isha + 90 |
| R17 | بعد التراويح | ba3d el tarawee7 · after taraweeh | `after_taraweeh` | Isha + 90 | — |

Rules (`PART_RULES` and `partOfDayOn` in `parts-of-day.ts`, applied by `resolveTimed` in `relative.ts`):

- **Which day.** Without a day word the part is today's, or tomorrow's once it is over: «بعد الضهر» said at 13:00,
  after Dhuhr + 30, is tomorrow's. A «قبل <صلاة>» is over only when the adhan has passed; a reminder «فكرني قبل المغرب»
  said inside the half hour before it fires now, not tomorrow. With a plain weekday, a part that has passed on that day
  moves a week on.
- **Friday.** «صلاة الجمعة» and «بعد صلاة الجمعة» said of another day are the next Friday's (F2.4 edge case).
- **Ramadan (R17).** The phrases resolve on any day; on a day that `ctx.calendar` does not mark as Ramadan the
  confidence is 0.6. Taraweeh belongs to the fasting day after it, so «التراويح» is checked against the next day.
- **R05 across midnight.** With hours such as 18:00–02:00, «آخر النهار» said at 01:00 is the end of the shift still
  running (02:00); once the hours are over it is the next day's end. A workspace `work_hours` override wins for items
  filed there (F2.4 AC13).
- **Lexicon pairs.** «الضهر» may be written `dhuhr` or `noon`, «بعد الضهر» `after_dhuhr` or `afternoon`, «المغرب»/«المسا»
  `maghrib` or `evening`: each pair resolves to the same instant.
- **Results.** Precision `exact`; `window` carries the span for the explanation; R17's rule id wins over the day's.

### Clock times (R03)

| Arabic | Franco / English | Resolves to | Rules and edge cases |
| --- | --- | --- | --- |
| الساعة 5، الساعة ٥، 5 بالظبط | el sa3a 5, sa3a 5 · at 5, 5 o'clock | 17:00 | A bare hour 1–6 is afternoon (13:00–18:00); 12 is noon. Eastern digits read as Western. |
| الساعة 8 | sa3a 8 · at 8 | the nearer upcoming of 08:00 and 20:00 | 7–11 keep both readings inside the waking window 07:00–23:00. When both are within 18 h of `now`, the user is asked (`ambiguity` am/pm, confidence 0.6), the nearer being the default. Under `bare_hour_policy: 'ask'` 7–11 always ask. |
| 8 الصبح، 8 بالليل، 2 بالليل، 11 الضهر، 2 الضهر، 5 العصر، 7 المغرب | 8 el sob7, 8 bel leil · 8 am, 8 pm, in the morning, at night | 08:00, 20:00, 02:00, 11:00, 14:00, 17:00, 19:00 | A qualifier picks the reading: «بالليل» is 01:00–04:00 for 1–4 and PM for 5–11; «الضهر» is AM for 7–12 and PM otherwise; «الصبح» is always AM («12 الصبح» is noon). |
| ستة إلا ربع، اتنين ونص، خمسة وتلت، تسعة إلا تلت، خمسة ونص إلا خمسة | setta ella rob3, etnein w nos · quarter to six, half past two, five thirty | 17:45, 14:30, 17:20, 08:40 or 20:40 (as R03), 17:25 | Minute words: خمسة 5, عشرة 10, ربع 15, تلت/عشرين 20, نص 30, and digits. «و» adds, «إلا» subtracts. The waking window is checked on the hour said, so «سبعة إلا ربع» keeps 06:45 and 18:45. |
| 21:00، 08:30 | noon, midday, midnight | as written | A leading zero or an hour past 12 is the 24-hour clock, with no second reading. |

A number counts as an hour only with evidence: «الساعة»/«sa3a»/«at» before it, minutes or a part of the day after
it, «5:30», «بالظبط», or nothing else in `raw`. So «5 مارس», «يوم 5» and «كمان 5 دقايق» are not times. A number
followed by a unit of days, weeks, months, years or hours (أيام، اسبوع، شهر، سنة، ساعات · ayam, esbo3, shahr · days,
weeks, months, hours) is a count, never an hour, even with a part of the day after it: «بعد 3 ايام الصبح» and «بعد
العيد بـ 3 أيام الصبح» are 09:00 on that day, not 03:00.
Functions: `parseSpokenTime`, `clockReadings`, `spokenTimeOf` (`spoken-time.ts`), then `fromClock` (no day word),
`resolveTimed` (with a day) or `hijriDayWithClock` (on a Hijri event). A clock time on a day word is that day's; on
«النهارده» once passed it rolls to tomorrow.

**A named day with a bare hour, said on that day (R06, R16).** The day word fixes the day, so a bare 7–11 keeps the
reading it has on any other such day: the earlier one («الخميس الساعة 11» = 11:00). Said on that Thursday:

| Said on Thursday at | «الخميس الساعة 11» | «الخميس ده الساعة 11» |
| --- | --- | --- |
| 10:00 (11:00 still ahead) | today 11:00; asks about 23:00 (both within 18 h) | same |
| 11:30 or 12:00 (11:00 over, 23:00 ahead) | asks: next Thursday 11:00 (default) or tonight 23:00, confidence 0.6 | asks: tonight 23:00 (default) or next Thursday 11:00 |
| 23:30 (both over) | next Thursday 11:00, no question | same |

Tonight is offered when it is within 18 h of `now`, and always under `bare_hour_policy: 'ask'`. A single reading (a
1–6 hour, 12, a qualifier such as «بالليل», a 24-hour time) has nothing to ask: it is today's until it passes, then
next week's. Timed ranges follow the same rule («الخميس من 8 لـ10» at noon: next Thursday 08:00–10:00 or tonight
20:00–22:00). A Hijri event has no next occurrence to default to: «أول يوم رمضان الساعة 8» said on that day after
08:00 is refused (`hijri_event_time_passed`) and F2.9 asks, rather than taking 20:00 silently. Functions:
`firstReadingOver` and `sameDayOrNextWeek` (`relative.ts`), `hijriDayWithClock` (`calendar-events.ts`).

### Weekdays (R06, R07)

Weekday words: السبت · الحد/الأحد · الاتنين/الإثنين · التلات/الثلاثاء · الأربع/الأربعاء · الخميس · الجمعة, with «يوم» before
them, Franco (el sabt, el 7ad, el etnein, el talat, el arba3, el khamis / el 5amis, el gom3a) and English. The
colloquial «الحد», «الاتنين», «التلات» and «الأربع» are also ordinary words (the limit, both, the three, the four), so
the lexicon counts them only next to «يوم», «كل» or a qualifier.

| Rule | Arabic | Franco / English | Qualifier | Resolves to | Rules and edge cases |
| --- | --- | --- | --- | --- | --- |
| R06 | الخميس، يوم الخميس، الخميس ده | el khamis · thursday, this thursday | `plain` / `this` | the next Thursday, **today included** | A time that has passed on that day moves it a week on. With a bare 7–11 whose morning reading has passed but whose evening one has not, the user is asked ([above](#clock-times-r03)); «ده» defaults to tonight. |
| R07 | الخميس الجاي، الخميس اللي جاي | el khamis el gai · next thursday, Thursday الجاي | `next` | that Thursday when it is 3 or more days ahead | Never today: said on a Thursday it is a week away. Within 2 days (said Tue or Wed) the user is asked `[nearer, later]`, the later (+7) being the default, confidence 0.5 (F2.4 AC3). |
| R07 | الخميس اللي بعد الجاي | elly ba3d el gay · thursday after next | `after_next` | R07's day + 7 | Near case asks the same way, a week later. |
| R06 | الخميس اللي فات | elly fat · last thursday | `last` | the previous Thursday, never today | |

Function: `weekdayPoint` (`relative.ts`). The day counts from the calendar date of `now`, not the user-day (see the
gaps).

### Weeks (R08, R09, R10)

| Rule | Arabic | Franco / English | WhenSpec | Resolves to | Rules and edge cases |
| --- | --- | --- | --- | --- | --- |
| R08 | الأسبوع ده | this week | `anchor: 'week'`, `qualifier: 'this'` | a task: `due_date` = this week's last workday (**Friday**), precision `week` | A meeting or other non-`due` role gets the range Saturday–Friday. |
| R08 | الأسبوع الجاي | el esbo3 el gai · next week | `qualifier: 'next'` | a task: next week's last workday = **Friday** (D-098); said Tue 12 Jan 2027 → Fri 22 Jan | With a workspace week Sun–Thu, Thursday. `scheduled_for` stays unset. With `relation: 'by'` («لازم يخلص الأسبوع الجاي») the same day. |
| R09 | آخر الأسبوع، نهاية الأسبوع | akher el esbo3, a5er el esbo3 · end of the week, weekend | `week_part: 'end'` | the last workday of this week: **Friday** (D-097) | Said on that day after its work hours end (after 21:00 by default), or later, it is next week's. With `work_days` excluding Friday, the last day left (F2.4 AC2). English «weekend» maps here too. |
| R10 | أول الأسبوع، أول الأسبوع الجاي، بداية الأسبوع | awel el esbo3 · start of the week | `week_part: 'start'` | the first workday of the week: **Saturday** by default | «أول الأسبوع» (this week) once its first workday has passed is next week's. With `week_start` Sunday and work days Sun–Thu, Sunday. |

Weeks come from `weekStartOf(today, week_start)`; `weekReading` sets the due day with `week_end_convention =
last_workday`. Functions: `weekPoint`, `weekReading`, `workdaysOf` (`relative.ts`), `effectiveWorkWeek`.

### Months (R11)

| Arabic | Franco / English | `month_part` | Resolves to | Rules and edge cases |
| --- | --- | --- | --- | --- |
| آخر الشهر، نهاية الشهر | akher el shahr · end of the month | `end` | the last calendar day, precision `day` | Leap years handled: «آخر فبراير» 2028 is 29 Feb. |
| أول الشهر، بداية الشهر، أول الشهر الجاي | awel el shahr · start of the month | `start` | the 1st | «أول الشهر» said after the 1st is next month's 1st. |
| نص الشهر، منتصف الشهر | nos el shahr · mid month | `mid` | the 15th | Said after the 15th, next month's. |
| الشهر ده، الشهر الجاي | el shahr · this month, next month | none | a task: the month's last day, precision `month`; other roles: the whole month as a range | |

Gregorian only (`month_end_convention = calendar`). Function: `monthPoint` (`relative.ts`).

### Relations (R12, R13, R14)

| Rule | Arabic | Franco / English | `relation` | Resolves to | Rules and edge cases |
| --- | --- | --- | --- | --- | --- |
| R12 | قبل الخميس | abl el khamis · before thursday | `before` | the day before, to its end: Wednesday | Said on Thursday, it is next Thursday's eve. «قبل بكرة» before Fajr ends at the rollover instant. A week or a month moves on likewise. |
| R13 | لحد الخميس، لغاية الخميس، الخميس بالكتير | la7ad el khamis · by, until, no later than thursday | `by` | Thursday inclusive | On a week or a month, its due day (R08). |
| — | بعد الخميس | ba3d el khamis · after thursday | `after` | the day after: Friday | Not a row of its own in F2.4. |
| R14 | من الحد للخميس | men el 7ad lel khamis · from sunday to thursday | `range` + `range_end` | range Sun–Thu, precision `day` | The end is the first such day on or after the start. |
| R14 | من 3 لـ 5، من بعد الضهر للمغرب | from 3 to 5 | `range` with clock times or parts | range of instants, precision `exact` | The end is the first time after the start («من 11 لـ 1» at 23:00 ends at 01:00). A bare start hour asks am/pm as R03 does. A range that has started moves to tomorrow (no day word) or next week (plain weekday). |
| R14 | من بكرة لحد العيد، من أول رمضان لحد العيد | | `range` with a Hijri end | range to the first day of that event | See R16. |
| R14 | الأسبوع الجاي كله، في مارس | | `range` without an end on a span | the whole week or month | |

Note: R12 and R13 results carry the rule of the day they name (`R06` for a weekday, `R08` for a week), not `R12`/`R13`;
the relation is applied in `resolveDated` and `before` (`relative.ts`). Ranges: `resolveRange`, `bareClockRange`.

### Absolute dates (R19)

| Arabic | Franco / English | WhenSpec `date` | Resolves to | Rules and edge cases |
| --- | --- | --- | --- | --- |
| 15/3، 15-3، ١٥ مارس، خمستاشر تلاتة | 15 march, 15 may | `{day: 15, month: 3, year: null, calendar: 'gregorian'}` | 15 March, this year or the next | Day/month order is D/M (the model writes it). A date that has passed this year is next year's. 29/2 waits for the next leap year. |
| 15/3/27، 15/3/2027 | | with `year` | that day | Two-digit years are 20xx. 31/2/2027 is refused (`date_out_of_range`). |
| يوم 15 | | `{day: 15, month: null}` | this month's 15th, else next month's | |
| في مارس | | `{day: null, month: 3}` + `relation: 'range'` | the whole month, precision `month` (reported as R14) | |
| ١٠ رمضان، 1 شوال | | `calendar: 'hijri'` | the Gregorian day from the Umm al-Qura table | «30 رمضان» in a 29-day month is its last day. Outside the table: `not_implemented`. |

Month names: يناير … ديسمبر (with أبريل/إبريل, يونيو/يونية, يوليو/يوليه), English and Franco (yanayer, febrayer, mares,
abril, mayo, yonyo, yolyo, aghostos, sebtamber, oktober, novamber, desamber), and the Hijri months except «صفر» (also
"zero"). English «may» counts only next to a number. A time log leans back: «15/3» logged in April is last March.
Functions: `dateSpan`, `gregorian`, `hijri` (`absolute-date.ts`), `datePoint` (`relative.ts`).

### Recurrence (R15)

| Arabic | Franco / English | Resolves to (RRULE) | Time of each occurrence |
| --- | --- | --- | --- |
| كل يوم، يوميًا | kol yom · every day, daily | `FREQ=DAILY` | all day, a clock time or a prayer anchor |
| كل يوم حد، كل خميس، كل جمعة، كل سبت | kol khamis · every thursday | `FREQ=WEEKLY;BYDAY=TH` | as above |
| كل أسبوع، أسبوعيًا، كل أسبوعين | kol esbo3 · every week, weekly | `FREQ=WEEKLY;BYDAY=<today's weekday>`, `INTERVAL=2` for «أسبوعين» | |
| كل شهر، كل أول شهر، كل آخر شهر | kol shahr, kol awel shahr · every month | `FREQ=MONTHLY;BYMONTHDAY=1` / `=-1` | |
| كل سنة 15/3 | kol sana · every year | `FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=15` | |
| كل يوم الصبح، كل يوم بعد الفجر | | `FREQ=DAILY` | 09:00; a prayer anchor (`reminders.anchor` + `offset_min`) for prayer parts |
| كل جمعة بعد الصلاة | | `FREQ=WEEKLY;BYDAY=FR` | Friday Dhuhr + 45 |
| كل خميس نص الليل | | `FREQ=WEEKLY;BYDAY=FR` at 00:00 | a time after midnight moves the rule a day on |
| كل يوم الساعة 8 | | `FREQ=DAILY` | **always asks** 08:00 or 20:00 (confidence 0.6), since the nearer reading depends on when it was said |
| من بكرة كل يوم | | `FREQ=DAILY` from tomorrow (R01 with the rollover) | |

`WKST` is written from `week_start`. The series is evaluated on civil days in the user's zone, so an occurrence keeps
its wall-clock time across a clock change. Functions: `resolveRecurrenceSpec`, `ruleOf`, `timesOf`, `shiftRule`,
`earliestDay` (`rrule.ts`); expansion in `recurrence.ts`.

### Hijri events and Ramadan (R16)

Read from `ctx.calendar` (`core/calendar` over `calendar_overrides`, kinds `ramadan`, `eid_fitr`, `eid_adha`): the
computed Umm al-Qura rows, with an owner-shifted row winning; never from `seasons`, and not dependent on
`religious_features_enabled`.

| Arabic | Franco / English | `hijri_event` | Resolves to | Rules and edge cases |
| --- | --- | --- | --- | --- |
| في رمضان | ramadan · ramadan | `ramadan` | range: the whole month (the running one if inside it) | |
| أول رمضان، أول يوم رمضان، بداية رمضان | awel ramadan · first day of ramadan | `ramadan_start` | its first day | the next one that has not begun |
| آخر رمضان، آخر يوم رمضان | akher ramadan · end of ramadan | `ramadan_end` | its last day | |
| العشر الأواخر | el 3ashr el awakher · last ten nights | `ramadan_last_ten` | range: 21 Ramadan → last day | |
| عيد الفطر، العيد الصغير | 3eed el fetr · eid al fitr, small eid | `eid_fitr` | its first day | |
| عيد الأضحى، العيد الكبير | 3eed el adha · eid al adha, big eid | `eid_adha` | its first day | |
| العيد | el 3eed · eid | `eid` | the next Eid (Fitr or Adha) | When the other Eid also starts within 60 days, the user is asked (confidence 0.5). |
| بعد العيد | ba3d el 3eed | `eid` + `relation: 'after'` | the day after the Eid ends, precision `week` (a loose week) | «بعد العيد بيومين» = 2 days after its last day, precision `day`. A running Eid counts. |
| قبل العيد، قبل رمضان | | `relation: 'before'` | the day before it starts | |
| قبل رمضان بأسبوع | | `ramadan_start` + `offset.weeks: -1` | first day − 7 | Offsets in days, weeks or months only. |
| أول يوم رمضان بعد الفطار | | + `part_of_day` | that day's Maghrib + 45 | Only when the event is exactly one day with nothing to ask; a part already past on it is refused (`hijri_event_part_passed`). |
| أول يوم رمضان الساعة 5 | awel yom ramadan el sa3a 5 · first day of ramadan at 5 | + a clock time (in `time` or only in `raw`) | that day at 17:00 (R03), precision `exact`, rule `R16` | Only when the event is exactly one day with nothing to ask. A bare 7–11 is the earlier reading, asked as R03 when both are within 18 h (or under `ask`). Said on the event day once the earlier reading is over, refused (`hijri_event_time_passed`). A time log, a range or «بعد العيد» with a time: `hijri_event_with_time`. |

Every result from a row not yet confirmed carries `calendar_unconfirmed: 'computed'`, so the explanation says
«حسب التقويم — أكّد بداية رمضان». Functions: `resolveHijriEvent`, `eventSpans`, `upcoming`, `valueOf`,
`hijriDayWithPart`, `hijriDayWithClock`, `hijriRangeEnd` (`calendar-events.ts`).

### Fuzzy (R20)

| Arabic | Franco / English | `fuzzy` | Resolves to |
| --- | --- | --- | --- |
| في أقرب وقت، أقرب وقت، بأسرع وقت، في أقرب فرصة، أول ما أقدر | a2rab wa2t · asap, as soon as possible | `asap` | no due date, precision `fuzzy`; priority unchanged, the planner may schedule it |
| قريب، قريبًا، قريب أوي | 2orayeb · soon, shortly | `soon` | same |
| الفترة الجاية، الأيام الجاية | el fatra el gaya · coming days, the coming period | `coming_period` | same |

«قريب» alone is weak in the lexicon (it also means "near" and "a relative"). Function: `fuzzy` (`resolve.ts`).

### Egyptian holidays (R21): built, not reachable from a capture yet

`resolveHoliday(query, ctx)` (`calendar-events.ts`) resolves a named holiday («بعد شم النسيم» = the next day,
«قبل إجازة 6 أكتوبر» = the day before) and an unnamed «الإجازة» (the next holiday block; asks when two start within 14
days; «بعد الإجازة» = the first workday after the block by the effective `work_days`). Curated rows not yet confirmed
carry `calendar_unconfirmed: 'curated'` («حسب القايمة — ممكن تتغيّر بقرار»). WhenSpec v1 has no holiday anchor, so the
pipeline cannot reach it: the fixture file records R21 under `unrepresentable`, and the function is tested in
`calendar-events.test.ts`. A v2 `anchor: 'holiday'` with `holiday: HolidayKey | null` would map onto `HolidayQuery`
one to one.

## Worked examples

From the fixtures (`f2_4_rows.json`, T2.4-90) and the code, default settings, Cairo, January 2027
(Saturday-start week; Sun 10 Jan, Tue 12 Jan, Wed 13 Jan, Fri 15 Jan).

| Said | When | Result |
| --- | --- | --- |
| بكرة | Sun 10:00 | Mon 11 Jan |
| بكرة | Wed 01:30, Fajr 04:50 | Wed 13 Jan, rollover applied |
| لازم أخلص ده النهارده | Wed 01:30, Fajr 04:50 | due Wed 04:50 (`fajr`); Wed 13 Jan (`midnight`) |
| بعد الضهر | Sun 10:00 | 12:32 (Dhuhr 12:02 + 30) |
| الساعة 5 | Sun 10:00 | 17:00 |
| الساعة 8 | Sun 07:00 | asks: 08:00 (default) or 20:00 |
| الساعة 8 | Sun 10:00 | 20:00 |
| ستة إلا ربع / اتنين ونص | Sun 10:00 | 17:45 / 14:30 |
| آخر النهار | Sun 10:00 | 21:00; 18:00 in a workspace with hours 10:00–18:00 |
| الخميس الجاي | Sun 10:00 | Thu 14 Jan |
| الخميس الجاي | Wed 10:00 | asks: Thu 14 or Thu 21 (default) |
| الأسبوع الجاي | Tue 10:00 | Fri 22 Jan; Thu 21 Jan in a workspace working Sun–Thu |
| آخر الأسبوع | Sun 10:00 | Fri 15 Jan; Thu 14 Jan in a workspace working Sun–Thu |
| آخر الأسبوع | Fri 22:00 | Fri 22 Jan (this week's work hours are over) |
| أول الأسبوع الجاي | Sun 10:00 | Sat 16 Jan |
| قبل الخميس | Sun 10:00 | Wed 13 Jan |
| من الحد للخميس | Sat 9 Jan 10:00 | Sun 10 – Thu 14 Jan |
| بعد صلاة الجمعة | Sun 10:00 | Fri 15 Jan 12:49 |
| 1/1 | Sun 10 Jan | 1 Jan 2028 |
| ١٠ رمضان | Sun 10 Jan | 17 Feb 2027 |
| أول يوم رمضان / قبل رمضان بأسبوع | Sun 10 Jan | 8 Feb / 1 Feb 2027 |
| أول يوم رمضان الساعة 5 | Sun 10 Jan | 8 Feb 2027 17:00 |
| الخميس الساعة 11 | Thu 14 Jan 12:00 | asks: Thu 21 Jan 11:00 (default) or Thu 14 Jan 23:00 |
| الخميس ده الساعة 11 | Thu 14 Jan 12:00 | asks: Thu 14 Jan 23:00 (default) or Thu 21 Jan 11:00 |
| بعد العيد بـ 3 أيام الصبح | Sun 10 Jan | 14 Mar 2027 09:00 |
| بعد العيد | Sun 10 Jan | 12 Mar 2027, precision `week` |

## Not supported yet

These return `not_implemented` (F2.9 asks the user) or `invalid` (`extract.datetime` re-parses). The `feature` string
is what the result carries.

| Phrase | Result | Why |
| --- | --- | --- |
| بكرة بعد ساعتين، الخميس بعد ساعة | `hours_on_day` | An offset in hours on a named day. |
| الأسبوع الجاي الساعة 5، في رمضان بعد الفطار (one-off) | `time_on_span` / `hijri_event_with_time` | A time on a span of days. |
| فطرت أول يوم رمضان الساعة 5، من أول يوم رمضان الساعة 5 للعيد، بعد العيد الساعة 5 | `hijri_event_with_time` | A time on a Hijri event in a time log, a range or the loose week of «بعد العيد». |
| أول يوم رمضان الساعة 8 (said that day at 09:00) | `hijri_event_time_passed` / `hijri_event_part_passed` | The time or part is over on the event day; no later occurrence to offer. |
| كل رمضان، كل عيد | `hijri_event_recurrence` | Hijri recurrences. |
| كل سنة ١٠ رمضان | `recurrence:hijri_yearly` | Yearly Hijri dates. |
| كل يوم من 15/3 | `recurrence:anchor:date` | A series that starts on a date (a day word works: «من بكرة كل يوم»). |
| كل يوم لحد الخميس، كل يوم بعد العيد | `recurrence:relation:by`, `recurrence:relation:after` | A recurrence with an end or a relation. |
| بعد شم النسيم، بعد الإجازة، قبل إجازة 6 أكتوبر | no WhenSpec field | R21 (above). |
| قريب من الخميس، قريب الساعة 5 | `fuzzy_with_date` (invalid) | A fuzzy word with a date. |
| صفر (the Hijri month) | not in the lexicon | Also "zero". |
| 31/2/2027، 30/2 every year | `date_out_of_range` / `recurrence_out_of_range` (invalid) | No such day. |

## Gaps between code and spec

- **R21 holidays** are built (`resolveHoliday`) but WhenSpec v1 cannot carry a holiday, so no capture reaches them.
- **R19 past dates in notes.** The spec keeps a past date in the current year for a `note`/`decision`; the resolver
  does not know the item type, so such a note leans forward like any other item. Only time logs (`role: 'log'`) lean
  back.
- **User-day for weeks and weekdays.** Only the R01 day words count from the user-day; weekdays, weeks and months count
  from the calendar date of `now`. «الأسبوع الجاي» said Saturday 01:00, before Fajr, is the week after the one that just
  began on the calendar. Recorded as an open owner question at the top of `relative.ts`.
- **R12/R13 rule ids.** The result's `rule` is the day's rule (`R06`, `R08`, …), not `R12`/`R13`.
- **Suhoor offset.** R17 «السحور» uses the fixed `DEFAULT_SUHOOR_OFFSET_MIN` (60), not the owner's
  `religious_prefs.ramadan_profile.suhoor_offset_min`.

## Keeping this page in sync

- A new F2.4 row gets a fixture in `f2_4_rows.json` first (T2.4-90 fails CI otherwise), then a line here.
- A new word goes into `DATE_LEXICON` (bump `DATE_LEXICON_VERSION`) and, when it is Franco for a single Arabic word, into
  the Franco lexicon of F2.2; list it in the table above.
- A change of a default in `time_prefs`, or of an offset constant in `parts-of-day.ts`, changes the
  [context table](#the-context-and-its-defaults), the reference tables and both help pages.
