// SPDX-License-Identifier: AGPL-3.0-only
// The calendar of E4 F4.5 Behavior 4 (T4.5-09), built from our own views (docs/spikes/calendar.md): day, 3 days, week
// and month. Days are a row of columns that starts at the start side, so the week runs right to left in Arabic without
// anything turned around. Blocks stand by `start`/`end`; a drag is measured left to right and turned into days with
// `daysMoved`. Every drag has a menu entry, a screen-reader action and keys (WCAG 2.5.7). The view only shows and
// reports: the screen reads the rows and writes the moves.
import { toLocal } from '@dawwen/core/zone';
import type { Day, Format, WallTime } from '@dawwen/i18n';
import {
  type Anchor,
  Button,
  CalendarBlock,
  calendarBlockLook,
  CalendarDayButton,
  type CalendarKey,
  IconButton,
  MenuPanel,
  type MenuGroup,
  RADII,
  SegmentedControl,
  SPACING,
  Text,
  towardsEnd,
  useDirection,
  useTheme,
  type Weekday,
} from '@dawwen/ui';
import {
  type ComponentRef,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  PanResponder,
  ScrollView,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import { useI18n } from '../i18n';
import { daysMoved, type Hours, minutesMoved, slotBox } from '../time-grid';
import {
  allDayOf,
  type CalendarEntry,
  type CalendarViewKind,
  CALENDAR_VIEWS,
  type DaySegment,
  daysFromTo,
  daysOfView,
  entriesOfDay,
  entryDay,
  isDayOff,
  MINUTE_STEP,
  monthCell,
  type Move,
  segmentsOfDay,
  stepAnchor,
} from './model';

/** The whole day, one hour in 48 points: the view scrolls to the morning when it opens. */
export const CALENDAR_HOURS: Hours = { first: 0, last: 24, height: 48 };
/** Where the time grid opens: 7:00. */
const FIRST_SHOWN_HOUR = 7;
/** How many entries the all-day lane of a day lists before "+N". */
const ALL_DAY_LIMIT = 3;

const VIEW_LABELS = {
  day: 'calendar.view_day',
  three_days: 'calendar.view_three_days',
  week: 'calendar.view_week',
  month: 'calendar.view_month',
} as const;

export interface CalendarViewProps {
  view: CalendarViewKind;
  anchor: Day;
  /** The user-day of now, for the "today" marks. */
  today: Day;
  now: Date;
  zone: string;
  weekStart: Weekday;
  /** `time_prefs.work_days`: the other days are shaded as days off. */
  workDays: readonly number[];
  entries: readonly CalendarEntry[];
  format: Format;
  /** The Hijri day under the Gregorian one; shown only where the engine has the calendar (`supportsHijri`). */
  showsHijri?: boolean;
  onChangeView: (view: CalendarViewKind) => void;
  onChangeAnchor: (day: Day) => void;
  onOpen: (entry: CalendarEntry) => void;
  onMove: (entry: CalendarEntry, move: Move) => void;
  /**
   * Drawn over each day column of the time grid, under the blocks: the prayer markers of F5.6 (`DayPrayerMarkers`,
   * PR #277) join here, and any other per-day marker (holidays from M3, D-041).
   */
  renderDayOverlay?: (day: Day, hours: Hours) => ReactNode;
}

export function CalendarView(props: CalendarViewProps) {
  const { view, anchor, weekStart, entries } = props;
  const { t } = useI18n();
  const days = useMemo(() => daysOfView(view, anchor, weekStart), [view, anchor, weekStart]);
  // The menu stays mounted after it closes: it runs the chosen entry once it has gone (`MenuPanel`).
  const [menu, setMenu] = useState<{ entry: CalendarEntry; anchor: Anchor; isOpen: boolean }>();
  const controls: EntryControls = {
    ...props,
    days,
    openMenu: (entry, at) => {
      setMenu({ entry, anchor: at, isOpen: true });
    },
  };
  return (
    <View style={styles.calendar} testID="calendar">
      <Toolbar {...props} days={days} />
      {view === 'month' ? <MonthGrid {...controls} /> : <TimeGrid {...controls} />}
      {menu && (
        <MenuPanel
          isOpen={menu.isOpen}
          onClose={() => {
            // The same state when it is closed already, so a second close renders nothing.
            setMenu((shown) => (shown?.isOpen ? { ...shown, isOpen: false } : shown));
          }}
          anchor={menu.anchor}
          label={t('calendar.actions', { title: menu.entry.title })}
          groups={menuGroups(menu.entry, controls, t)}
          testID="calendar-menu"
        />
      )}
      {entries.length === 0 && (
        <Text color="muted" style={styles.empty} testID="calendar-empty">
          {t('calendar.empty')}
        </Text>
      )}
    </View>
  );
}

// ── Toolbar ─────────────────────────────────────────────────────────────────────────────────────────────────────────

function Toolbar({
  view,
  anchor,
  today,
  days,
  format,
  onChangeView,
  onChangeAnchor,
}: CalendarViewProps & { days: Day[] }) {
  const { t } = useI18n();
  const first = days[0] ?? anchor;
  const last = days.at(-1) ?? anchor;
  const title =
    view === 'month'
      ? format.month(anchor)
      : view === 'day'
        ? format.date(anchor)
        : t('calendar.range', {
            from: format.date(first, { weekday: false }),
            to: format.date(last, { weekday: false }),
          });
  const hijri = view === 'month' ? format.hijriMonth(anchor) : undefined;
  return (
    <View style={styles.toolbar}>
      <View style={styles.row}>
        {/* The row starts at the start side: "previous" is on the right in Arabic, and its chevron turns with it. */}
        <IconButton
          icon="chevron-left"
          label={t('calendar.previous')}
          onPress={() => {
            onChangeAnchor(stepAnchor(view, anchor, -1));
          }}
          testID="calendar-previous"
        />
        <View style={styles.title}>
          <Text variant="heading" isHeading testID="calendar-title">
            {title}
          </Text>
          {hijri && (
            <Text variant="caption" color="muted">
              {hijri}
            </Text>
          )}
        </View>
        <IconButton
          icon="chevron-right"
          label={t('calendar.next')}
          onPress={() => {
            onChangeAnchor(stepAnchor(view, anchor, 1));
          }}
          testID="calendar-next"
        />
        <Button
          label={t('calendar.today')}
          kind="secondary"
          onPress={() => {
            onChangeAnchor(today);
          }}
          testID="calendar-today"
        />
      </View>
      <SegmentedControl
        label={t('calendar.views')}
        options={CALENDAR_VIEWS.map((value) => ({ value, label: t(VIEW_LABELS[value]) }))}
        value={view}
        onChange={onChangeView}
        testID="calendar-views"
      />
    </View>
  );
}

// ── Entries: labels, actions, keys and drag ─────────────────────────────────────────────────────────────────────────

interface EntryControls extends CalendarViewProps {
  days: Day[];
  openMenu: (entry: CalendarEntry, at: Anchor) => void;
}

type T = ReturnType<typeof useI18n>['t'];

const DAY_LATER: Move = { days: 1, minutes: 0 };
const DAY_EARLIER: Move = { days: -1, minutes: 0 };
const TIME_LATER: Move = { days: 0, minutes: MINUTE_STEP };
const TIME_EARLIER: Move = { days: 0, minutes: -MINUTE_STEP };
const LONGER: Move = { days: 0, minutes: MINUTE_STEP, isResize: true };
const SHORTER: Move = { days: 0, minutes: -MINUTE_STEP, isResize: true };

/** The moves an entry offers, in the order of the menu and of the screen-reader actions. */
function movesOf(entry: CalendarEntry): { name: string; key: Parameters<T>[0]; move: Move }[] {
  if (entry.movable === 'none') return [];
  const days = [
    { name: 'later_day', key: 'calendar.action_later_day' as const, move: DAY_LATER },
    { name: 'earlier_day', key: 'calendar.action_earlier_day' as const, move: DAY_EARLIER },
  ];
  if (entry.movable === 'day') return days;
  return [
    ...days,
    { name: 'later_time', key: 'calendar.action_later_time', move: TIME_LATER },
    { name: 'earlier_time', key: 'calendar.action_earlier_time', move: TIME_EARLIER },
    { name: 'longer', key: 'calendar.action_longer', move: LONGER },
    { name: 'shorter', key: 'calendar.action_shorter', move: SHORTER },
  ];
}

/** The menu of an entry: open it, move it by a step, or "Move to" another day of the view. */
function menuGroups(entry: CalendarEntry, controls: EntryControls, t: T): MenuGroup[] {
  const { onOpen, onMove, days, format, zone } = controls;
  const groups: MenuGroup[] = [];
  if (entry.itemId) {
    groups.push({
      key: 'open',
      items: [
        { label: t('calendar.action_open'), onPress: () => onOpen(entry), testID: 'menu-open' },
      ],
    });
  }
  const moves = movesOf(entry);
  if (moves.length > 0) {
    groups.push({
      key: 'steps',
      items: moves.map(({ name, key, move }) => ({
        label: t(key),
        onPress: () => onMove(entry, move),
        testID: `menu-${name}`,
      })),
    });
    const from = entryDay(entry, zone);
    const targets = from ? days.filter((day) => day !== from).slice(0, 7) : [];
    if (from && controls.view !== 'month' && targets.length > 0) {
      groups.push({
        key: 'move_to',
        title: t('calendar.move_to'),
        items: targets.map((day) => ({
          label: format.date(day),
          onPress: () => onMove(entry, { days: daysFromTo(from, day), minutes: 0 }),
          testID: `menu-move-${day}`,
        })),
      });
    }
  }
  return groups;
}

/** What a screen reader says for an entry: its title, what it is, when, and whether it is done. */
function entryLabel(
  entry: CalendarEntry,
  segment: Pick<DaySegment, 'isContinued'> | undefined,
  format: Format,
  t: T,
): string {
  let when: string;
  if (entry.start) {
    const end = entry.end ?? entry.start;
    when =
      end.getTime() === entry.start.getTime()
        ? format.time(entry.start)
        : t('calendar.time_range', { from: format.time(entry.start), to: format.time(end) });
  } else if (entry.dueLabel) {
    when = t(`due.${entry.dueLabel}`, { which: 'other' });
  } else {
    when = t('calendar.all_day');
  }
  if (segment?.isContinued) when = t('calendar.continues', { when });
  return t('calendar.entry_label', {
    title: entry.title,
    kind: entry.kind === 'external' ? 'other' : entry.kind,
    when,
    done: entry.isDone ? 'yes' : 'other',
  });
}

/**
 * The keys of a focused entry on the web and the desktop: ←/→ a day towards that side of the screen (so → is a day
 * earlier in Arabic), ↑/↓ a quarter hour, Shift+↑/↓ shorter or longer. The context-menu key and Shift+F10 open the menu
 * (`CalendarBlock`).
 */
export function moveOfKey(
  event: Omit<CalendarKey, 'shiftKey'> & { shiftKey?: boolean },
  movable: CalendarEntry['movable'],
  direction: 'ltr' | 'rtl',
): Move | undefined {
  if (movable === 'none' || event.altKey || event.ctrlKey || event.metaKey) return undefined;
  switch (event.key) {
    case 'ArrowRight':
      return { days: towardsEnd(direction), minutes: 0 };
    case 'ArrowLeft':
      return { days: -towardsEnd(direction), minutes: 0 };
    case 'ArrowUp':
      if (movable !== 'time') return undefined;
      return event.shiftKey ? SHORTER : TIME_EARLIER;
    case 'ArrowDown':
      if (movable !== 'time') return undefined;
      return event.shiftKey ? LONGER : TIME_LATER;
    default:
      return undefined;
  }
}

/** A drag of a block: the distance while it moves, and where it was let go. A short move is a tap. */
function useDrag(
  isEnabled: boolean,
  onDrop: (dx: number, dy: number) => void,
  { isImmediate = false } = {},
) {
  const [shift, setShift] = useState({ dx: 0, dy: 0 });
  // The responder must stay the same during a drag, which renders on every move: it calls the latest `onDrop`.
  const drop = useRef(onDrop);
  useLayoutEffect(() => {
    drop.current = onDrop;
  });
  const responder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- `drop` is read only when the finger lifts, never while rendering.
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => isEnabled && isImmediate,
        onMoveShouldSetPanResponderCapture: (_, { dx, dy }) =>
          isEnabled && (Math.abs(dx) > 6 || Math.abs(dy) > 6),
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, { dx, dy }) => {
          setShift({ dx, dy });
        },
        onPanResponderRelease: (_, { dx, dy }) => {
          setShift({ dx: 0, dy: 0 });
          drop.current(dx, dy);
        },
        onPanResponderTerminate: () => {
          setShift({ dx: 0, dy: 0 });
        },
      }),
    [isEnabled, isImmediate],
  );
  return { shift, handlers: isEnabled ? responder.panHandlers : {} };
}

interface EntryProps {
  entry: CalendarEntry;
  controls: EntryControls;
  segment?: DaySegment;
  /** Turns the distance of a drag into a move; none: the entry does not drag here. */
  moveOfDrag?: (dx: number, dy: number) => Move;
  /** Turns the distance of the resize handle into a move of the end. */
  resizeOfDrag?: (dy: number) => Move;
  style?: StyleProp<ViewStyle>;
  isCompact?: boolean;
}

/** A block or a chip of an entry that drags; its look, label, actions and keys are `CalendarBlock`'s. */
function Entry({
  entry,
  controls,
  segment,
  moveOfDrag,
  resizeOfDrag,
  style,
  isCompact,
}: EntryProps) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const direction = useDirection();
  const { format, onOpen, onMove, openMenu } = controls;
  const canDrag = entry.movable !== 'none' && moveOfDrag !== undefined;
  const drag = useDrag(canDrag, (dx, dy) => {
    if (moveOfDrag) {
      const move = moveOfDrag(dx, dy);
      if (move.days !== 0 || move.minutes !== 0) onMove(entry, move);
    }
  });
  const resize = useDrag(
    entry.movable === 'time' && resizeOfDrag !== undefined,
    (_, dy) => {
      if (resizeOfDrag) {
        const move = resizeOfDrag(dy);
        if (move.minutes !== 0) onMove(entry, move);
      }
    },
    { isImmediate: true },
  );
  const moves = movesOf(entry);
  const isDragged = drag.shift.dx !== 0 || drag.shift.dy !== 0;
  return (
    <View
      {...drag.handlers}
      style={[
        style,
        // The screen measures from left to right, whatever the language: no mirror here (spike rule 3).
        { transform: [{ translateX: drag.shift.dx }, { translateY: drag.shift.dy }] },
        isDragged && styles.dragging,
      ]}
      testID={`entry-${entry.key}`}
    >
      <CalendarBlock
        kind={entry.kind}
        title={entry.title}
        detail={entry.dueLabel && t(`due.${entry.dueLabel}`, { which: 'other' })}
        label={entryLabel(entry, segment, format, t)}
        isDone={entry.isDone}
        isCompact={isCompact}
        onPress={() => {
          onOpen(entry);
        }}
        onOpenMenu={(at) => {
          openMenu(entry, at);
        }}
        menuLabel={t('calendar.actions', { title: entry.title })}
        actions={moves.map(({ name, key }) => ({ name, label: t(key) }))}
        onAction={(name) => {
          const found = moves.find((one) => one.name === name);
          if (found) onMove(entry, found.move);
        }}
        onKey={(key) => {
          const move = moveOfKey(key, entry.movable, direction);
          if (move) onMove(entry, move);
          return move !== undefined;
        }}
        testID={`entry-press-${entry.key}`}
      />
      {entry.movable === 'time' && resizeOfDrag && (
        <View
          {...resize.handlers}
          accessible={false}
          style={[styles.resize, { transform: [{ translateY: resize.shift.dy }] }]}
          testID={`entry-resize-${entry.key}`}
        >
          <View
            style={[styles.grip, { backgroundColor: calendarBlockLook(entry.kind, colors).text }]}
          />
        </View>
      )}
    </View>
  );
}

// ── Day heads ───────────────────────────────────────────────────────────────────────────────────────────────────────

function useDayLabel({ format, workDays, entries, zone }: CalendarViewProps) {
  const { t } = useI18n();
  return (day: Day) =>
    t('calendar.day_label', {
      date: format.phrases([format.date(day), format.hijriDayMonth(day)].filter(isText)),
      off: isDayOff(day, workDays) ? 'yes' : 'other',
      count: entriesOfDay(entries, day, zone).length,
    });
}

const isText = (text: string | undefined): text is string => text !== undefined && text !== '';

function DayHead({
  day,
  controls,
  isCompact,
}: {
  day: Day;
  controls: EntryControls;
  isCompact: boolean;
}) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const {
    format,
    today,
    workDays,
    showsHijri = true,
    view,
    onChangeView,
    onChangeAnchor,
  } = controls;
  const label = useDayLabel(controls)(day);
  const isOff = isDayOff(day, workDays);
  const isToday = day === today;
  const hijri = showsHijri ? format.hijriDayOfMonth(day) : undefined;
  return (
    <CalendarDayButton
      label={label}
      isToday={isToday}
      isDisabled={view === 'day'}
      onPress={() => {
        onChangeAnchor(day);
        onChangeView('day');
      }}
      style={isOff ? { ...styles.head, backgroundColor: colors.border } : styles.head}
      testID={`head-${day}`}
    >
      <Text variant="caption" color="muted">
        {format.weekday(day, { isShort: isCompact })}
      </Text>
      <View style={[styles.dayNumber, isToday && { backgroundColor: colors.accent }]}>
        <Text variant="label" style={isToday ? { color: colors.onAccent } : undefined}>
          {format.dayOfMonth(day)}
        </Text>
      </View>
      {hijri !== undefined && (
        <Text variant="caption" color="muted" testID={`hijri-${day}`}>
          {hijri}
        </Text>
      )}
      {isOff && !isCompact && (
        <Text variant="caption" color="muted">
          {t('calendar.day_off')}
        </Text>
      )}
    </CalendarDayButton>
  );
}

// ── Day, 3 days, week ───────────────────────────────────────────────────────────────────────────────────────────────

const GUTTER = 56;

function TimeGrid(controls: EntryControls) {
  const {
    days,
    entries,
    zone,
    format,
    today,
    now,
    workDays,
    renderDayOverlay,
    onChangeAnchor,
    onChangeView,
  } = controls;
  const { colors } = useTheme();
  const { t } = useI18n();
  const direction = useDirection();
  const [columnWidth, setColumnWidth] = useState(0);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const hours = CALENDAR_HOURS;
  const isCompact = days.length > 3;
  useEffect(() => {
    scroll.current?.scrollTo({ y: FIRST_SHOWN_HOUR * hours.height, animated: false });
  }, [hours.height]);
  const perDay = useMemo(
    () =>
      days.map((day) => ({
        day,
        allDay: allDayOf(entries, day),
        segments: segmentsOfDay(entries, day, zone),
      })),
    [days, entries, zone],
  );
  const nowMinutes = useMemo(() => {
    const { hour, minute } = toLocal(now, zone);
    return hour * 60 + minute;
  }, [now, zone]);
  const dayMove = (dx: number): Move => ({
    days: daysMoved(dx, columnWidth, direction),
    minutes: 0,
  });
  const timeMove = (dx: number, dy: number): Move => ({
    days: daysMoved(dx, columnWidth, direction),
    minutes: minutesMoved(dy, hours.height, MINUTE_STEP),
  });
  const resizeMove = (dy: number): Move => ({
    days: 0,
    minutes: minutesMoved(dy, hours.height, MINUTE_STEP),
    isResize: true,
  });
  const hasAllDay = perDay.some(({ allDay }) => allDay.length > 0);
  return (
    <View style={styles.grid}>
      <View style={styles.row}>
        <View style={styles.gutter} />
        {days.map((day) => (
          <View key={day} style={styles.column}>
            <DayHead day={day} controls={controls} isCompact={isCompact} />
          </View>
        ))}
      </View>
      {hasAllDay && (
        <View
          style={[styles.row, styles.allDayRow, { borderColor: colors.border }]}
          testID="all-day"
        >
          <View style={styles.gutter}>
            <Text variant="caption" color="muted">
              {t('calendar.all_day')}
            </Text>
          </View>
          {perDay.map(({ day, allDay }) => {
            const { shown, more } = monthCell(allDay, ALL_DAY_LIMIT);
            return (
              <View
                key={day}
                style={[
                  styles.column,
                  styles.lane,
                  isDayOff(day, workDays) && { backgroundColor: colors.border },
                ]}
                testID={`all-day-${day}`}
              >
                {shown.map((entry) => (
                  <Entry
                    key={entry.key}
                    entry={entry}
                    controls={controls}
                    {...(entry.movable !== 'none' && { moveOfDrag: dayMove })}
                    isCompact
                  />
                ))}
                {more > 0 && (
                  <More
                    count={more}
                    onPress={() => {
                      onChangeAnchor(day);
                      onChangeView('day');
                    }}
                    testID={`more-${day}`}
                  />
                )}
              </View>
            );
          })}
        </View>
      )}
      <ScrollView ref={scroll} style={styles.hours} testID="calendar-hours">
        <View style={styles.row}>
          <View style={styles.gutter}>
            {Array.from({ length: hours.last - hours.first }, (_, index) => (
              <Text key={index} variant="caption" color="muted" style={{ height: hours.height }}>
                {format.wallTime(`${String(hours.first + index).padStart(2, '0')}:00` as WallTime)}
              </Text>
            ))}
          </View>
          {perDay.map(({ day, segments }, index) => (
            <View
              key={day}
              role="group"
              aria-label={format.date(day)}
              testID={`day-${day}`}
              {...(index === 0 && {
                onLayout: (event: { nativeEvent: { layout: { width: number } } }) => {
                  setColumnWidth(event.nativeEvent.layout.width);
                },
              })}
              style={[
                styles.column,
                styles.lines,
                { height: (hours.last - hours.first) * hours.height, borderColor: colors.border },
                isDayOff(day, workDays) && { backgroundColor: colors.border },
              ]}
            >
              {Array.from({ length: hours.last - hours.first }, (_, hour) => (
                <View
                  key={hour}
                  accessible={false}
                  style={[
                    styles.hourLine,
                    { top: hour * hours.height, borderColor: colors.border },
                  ]}
                />
              ))}
              {renderDayOverlay && (
                <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
                  {renderDayOverlay(day, hours)}
                </View>
              )}
              {segments.map((segment) => {
                const box = slotBox(segment.start, segment.end, hours);
                const width = 100 / segment.lanes;
                return (
                  <Entry
                    key={segment.entry.key}
                    entry={segment.entry}
                    segment={segment}
                    controls={controls}
                    {...(segment.entry.movable !== 'none' &&
                      !segment.isContinued && {
                        moveOfDrag: timeMove,
                        resizeOfDrag: resizeMove,
                      })}
                    style={[
                      styles.block,
                      box,
                      { start: `${segment.lane * width}%`, width: `${width}%` } as const,
                    ]}
                  />
                );
              })}
              {day === today && (
                <View
                  accessible={false}
                  pointerEvents="none"
                  testID="now-line"
                  style={[
                    styles.nowLine,
                    {
                      top: ((nowMinutes - hours.first * 60) / 60) * hours.height,
                      backgroundColor: colors.danger,
                    },
                  ]}
                />
              )}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function More({ count, onPress, testID }: { count: number; onPress: () => void; testID: string }) {
  const { t } = useI18n();
  return (
    <CalendarDayButton
      label={t('calendar.more_label', { count })}
      onPress={onPress}
      style={styles.more}
      testID={testID}
    >
      <Text variant="caption" color="muted">
        {t('calendar.more', { count })}
      </Text>
    </CalendarDayButton>
  );
}

// ── Month ───────────────────────────────────────────────────────────────────────────────────────────────────────────

function MonthGrid(controls: EntryControls) {
  const { days, anchor, entries, zone, format, today, workDays, showsHijri = true } = controls;
  const { onChangeAnchor, onChangeView } = controls;
  const { colors } = useTheme();
  const direction = useDirection();
  const [cell, setCell] = useState({ width: 0, height: 0 });
  const weeks = useMemo(
    () => Array.from({ length: days.length / 7 }, (_, week) => days.slice(week * 7, week * 7 + 7)),
    [days],
  );
  // One pass over the entries per day of the grid; each cell then lists at most `MONTH_CELL_LIMIT`.
  const cells = useMemo(
    () => new Map(days.map((day) => [day, monthCell(entriesOfDay(entries, day, zone))])),
    [days, entries, zone],
  );
  const label = useDayLabel(controls);
  const month = anchor.slice(0, 7);
  const dragMove = (dx: number, dy: number): Move => ({
    days:
      daysMoved(dx, cell.width, direction) +
      7 * (cell.height > 0 ? Math.round(dy / cell.height) + 0 : 0),
    minutes: 0,
  });
  const openDay = (day: Day) => {
    onChangeAnchor(day);
    onChangeView('day');
  };
  return (
    <ScrollView style={styles.hours} testID="calendar-month">
      <View style={styles.row}>
        {(weeks[0] ?? []).map((day) => (
          <Text key={day} variant="caption" color="muted" style={[styles.column, styles.center]}>
            {format.weekday(day, { isShort: true })}
          </Text>
        ))}
      </View>
      {weeks.map((week, index) => (
        <View key={week[0] ?? index} style={styles.row}>
          {week.map((day, column) => {
            const { shown, more } = cells.get(day) ?? { shown: [], more: 0 };
            const isOther = day.slice(0, 7) !== month;
            const hijri = showsHijri ? format.hijriDayOfMonth(day) : undefined;
            return (
              <View
                key={day}
                role="group"
                aria-label={label(day)}
                testID={`cell-${day}`}
                {...(index === 0 &&
                  column === 0 && {
                    onLayout: (event: {
                      nativeEvent: { layout: { width: number; height: number } };
                    }) => {
                      const { width, height } = event.nativeEvent.layout;
                      setCell({ width, height });
                    },
                  })}
                style={[
                  styles.column,
                  styles.cell,
                  { borderColor: colors.border },
                  isDayOff(day, workDays) && { backgroundColor: colors.border },
                ]}
              >
                <CalendarDayButton
                  label={label(day)}
                  isToday={day === today}
                  onPress={() => {
                    openDay(day);
                  }}
                  style={styles.cellHead}
                  testID={`cell-head-${day}`}
                >
                  <View
                    style={[styles.dayNumber, day === today && { backgroundColor: colors.accent }]}
                  >
                    <Text
                      variant="caption"
                      color={isOther ? 'muted' : 'text'}
                      style={day === today ? { color: colors.onAccent } : undefined}
                    >
                      {format.dayOfMonth(day)}
                    </Text>
                  </View>
                  {hijri !== undefined && (
                    <Text variant="caption" color="muted">
                      {hijri}
                    </Text>
                  )}
                </CalendarDayButton>
                {shown.map((entry) => (
                  <Entry
                    key={entry.key}
                    entry={entry}
                    controls={controls}
                    {...(entry.movable !== 'none' && { moveOfDrag: dragMove })}
                    isCompact
                  />
                ))}
                {more > 0 && (
                  <More
                    count={more}
                    onPress={() => {
                      openDay(day);
                    }}
                    testID={`more-${day}`}
                  />
                )}
              </View>
            );
          })}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  calendar: { flex: 1, gap: SPACING.sm },
  toolbar: { gap: SPACING.sm, paddingHorizontal: SPACING.md },
  // A row puts its first child at the start side: on the right in Arabic.
  row: { flexDirection: 'row', alignItems: 'stretch' },
  title: { flex: 1, alignItems: 'center' },
  grid: { flex: 1 },
  gutter: { width: GUTTER, paddingHorizontal: SPACING.xs },
  column: { flex: 1, minWidth: 0 },
  center: { textAlign: 'center' },
  head: { alignItems: 'center', paddingVertical: SPACING.xs, gap: 2 },
  dayNumber: {
    minWidth: 28,
    height: 28,
    borderRadius: RADII.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  allDayRow: { borderBottomWidth: StyleSheet.hairlineWidth },
  lane: { gap: 2, padding: 2 },
  hours: { flex: 1 },
  lines: { borderStartWidth: StyleSheet.hairlineWidth },
  hourLine: {
    position: 'absolute',
    start: 0,
    end: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  block: { position: 'absolute', paddingHorizontal: 1 },
  dragging: { zIndex: 10, opacity: 0.85 },
  resize: {
    position: 'absolute',
    start: 0,
    end: 0,
    bottom: 0,
    height: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grip: { width: 16, height: 2, borderRadius: 1, opacity: 0.6 },
  nowLine: { position: 'absolute', start: 0, end: 0, height: 2 },
  more: { paddingHorizontal: SPACING.xs, minHeight: 24, justifyContent: 'center' },
  cell: { minHeight: 96, borderWidth: StyleSheet.hairlineWidth, padding: 2, gap: 2 },
  cellHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  empty: { textAlign: 'center', padding: SPACING.md },
});
