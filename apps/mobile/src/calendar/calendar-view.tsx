// SPDX-License-Identifier: AGPL-3.0-only
// The calendar of E4 F4.5 Behavior 4 (T4.5-09), built from our own views (docs/spikes/calendar.md): day, 3 days, week
// and month. Days are a row of columns that starts at the start side, so the week runs right to left in Arabic without
// anything turned around. Blocks stand by `start`/`end`; a drag is measured left to right and turned into days with
// `daysMoved`. Every drag has a menu entry, a screen-reader action and keys (WCAG 2.5.7). The view only shows and
// reports: the screen reads the rows and writes the moves.
import { isoDate, localDateOf, toLocal } from '@dawwen/core/zone';
import type { Day, Format, WallTime } from '@dawwen/i18n';
import {
  type Anchor,
  Button,
  CalendarBlock,
  type CalendarBlockHandle,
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
  type GestureResponderEvent,
  PanResponder,
  Platform,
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
/** How many entries the all-day lane of a day lists before "+N", in 3 days and a week; the day view lists them all. */
const ALL_DAY_LIMIT = 3;
/** How long a block moved with a key waits for its new place to take the focus back. */
const FOCUS_AFTER_MOVE_MS = 3000;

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
  const [focusAfterMove] = useState(() => new FocusAfterMove());
  const dayLabels = useDayLabels(props, days);
  const controls: EntryControls = {
    ...props,
    days,
    dayLabel: (day) => dayLabels.get(day) ?? '',
    openMenu: (entry, at) => {
      setMenu({ entry, anchor: at, isOpen: true });
    },
    keepFocus: (key) => {
      focusAfterMove.keep(key);
    },
    takesFocus: (key) => focusAfterMove.take(key),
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

/**
 * A block moved a day with a key shows again under another column, as a new block: that one takes the focus back, once,
 * if it shows soon after the key.
 */
class FocusAfterMove {
  private wanted: { key: string; until: number } | undefined;

  keep(key: string) {
    this.wanted = { key, until: Date.now() + FOCUS_AFTER_MOVE_MS };
  }

  take(key: string): boolean {
    const { wanted } = this;
    if (wanted?.key !== key || Date.now() > wanted.until) return false;
    this.wanted = undefined;
    return true;
  }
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
  /** What a screen reader says for a day: its dates, whether it is off, how much it holds. */
  dayLabel: (day: Day) => string;
  openMenu: (entry: CalendarEntry, at: Anchor) => void;
  /** The block of this entry that shows next takes the focus: it was moved with a key. */
  keepFocus: (key: string) => void;
  /** Whether a block that has just shown takes the focus; only the first one does. */
  takesFocus: (key: string) => boolean;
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

/** How far a pointer goes before it drags, in points: a shorter move is a tap. */
const DRAG_SLOP = 6;
/** How long a finger rests on a block before it drags it: a quicker move scrolls the grid, and never moves an item. */
export const DRAG_HOLD_MS = 300;

/**
 * Whether a move of the pointer starts a drag. A mouse drags at once; a finger has to rest on the block first, so a
 * swipe inside the scrolling grid stays a scroll.
 */
export function startsDrag({
  dx,
  dy,
  heldMs,
  isMouse,
}: {
  dx: number;
  dy: number;
  heldMs: number;
  isMouse: boolean;
}): boolean {
  if (Math.abs(dx) <= DRAG_SLOP && Math.abs(dy) <= DRAG_SLOP) return false;
  return isMouse || heldMs >= DRAG_HOLD_MS;
}

/** A mouse in a browser; `react-native-web` passes the type of the DOM event on. A phone has touches only. */
function isMouseEvent({ nativeEvent }: GestureResponderEvent): boolean {
  const { type } = nativeEvent as { type?: unknown };
  return Platform.OS === 'web' && typeof type === 'string' && type.startsWith('mouse');
}

/** Where a pointer is, on the page, from left to right whatever the language. */
const pointOf = ({ nativeEvent }: GestureResponderEvent) => ({
  x: nativeEvent.pageX,
  y: nativeEvent.pageY,
  at: nativeEvent.timestamp,
});

/**
 * A drag of a block: the distance while it moves, and where it was let go. A short move is a tap. The distance is from
 * where the pointer went down to where it is, not the sum of the moves the responder counted: that sum starts only when
 * the drag is granted and skips moves with the same time stamp, which a quick mouse in WebKit makes.
 */
function useDrag(
  isEnabled: boolean,
  onDrop: (dx: number, dy: number) => void,
  { isImmediate = false } = {},
) {
  const [shift, setShift] = useState({ dx: 0, dy: 0 });
  // The responder must stay the same during a drag, which renders on every move: it calls the latest `onDrop`.
  const drop = useRef(onDrop);
  // Where and when the pointer went down on the block: a finger drags only after it has rested.
  const down = useRef({ x: 0, y: 0, at: 0 });
  // A browser still sends a click when the mouse comes up on the block it dragged: that click does not open it.
  const hasDragged = useRef(false);
  useLayoutEffect(() => {
    drop.current = onDrop;
  });
  const responder = useMemo(() => {
    const distance = (event: GestureResponderEvent) => {
      const { x, y } = pointOf(event);
      return { dx: x - down.current.x, dy: y - down.current.y };
    };
    // eslint-disable-next-line react-hooks/refs -- the refs are read in the gesture, never while rendering.
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: (event) => {
        down.current = pointOf(event);
        hasDragged.current = false;
        return isEnabled && isImmediate;
      },
      onMoveShouldSetPanResponderCapture: (event) =>
        isEnabled &&
        startsDrag({
          ...distance(event),
          heldMs: pointOf(event).at - down.current.at,
          isMouse: isMouseEvent(event),
        }),
      onPanResponderGrant: () => {
        hasDragged.current = true;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (event) => {
        setShift(distance(event));
      },
      onPanResponderRelease: (event) => {
        const { dx, dy } = distance(event);
        setShift({ dx: 0, dy: 0 });
        drop.current(dx, dy);
      },
      onPanResponderTerminate: () => {
        setShift({ dx: 0, dy: 0 });
      },
    });
  }, [isEnabled, isImmediate]);
  /** Whether the press that comes now ends a drag; it asks once. */
  const endsDrag = () => {
    const was = hasDragged.current;
    hasDragged.current = false;
    return was;
  };
  return { shift, handlers: isEnabled ? responder.panHandlers : {}, endsDrag };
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
  const { format, onOpen, onMove, openMenu, keepFocus, takesFocus } = controls;
  const block = useRef<CalendarBlockHandle>(null);
  useEffect(() => {
    if (takesFocus(entry.key)) block.current?.focus();
    // Only when the block shows: the one that a key moved here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
        ref={block}
        kind={entry.kind}
        title={entry.title}
        detail={entry.dueLabel && t(`due.${entry.dueLabel}`, { which: 'other' })}
        label={entryLabel(entry, segment, format, t)}
        isDone={entry.isDone}
        isCompact={isCompact}
        onPress={() => {
          if (!drag.endsDrag()) onOpen(entry);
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
          if (move) {
            keepFocus(entry.key);
            onMove(entry, move);
          }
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

/** The labels of the days shown, worked out when the days or the entries change, not at each tick of the clock. */
function useDayLabels(
  { format, workDays, entries, zone }: CalendarViewProps,
  days: readonly Day[],
) {
  const { t } = useI18n();
  return useMemo(
    () =>
      new Map(
        days.map((day) => [
          day,
          t('calendar.day_label', {
            date: format.phrases([format.date(day), format.hijriDayMonth(day)].filter(isText)),
            off: isDayOff(day, workDays) ? 'yes' : 'other',
            count: entriesOfDay(entries, day, zone).length,
          }),
        ]),
      ),
    [days, entries, format, t, workDays, zone],
  );
}

const isText = (text: string | undefined): text is string => text !== undefined && text !== '';

/**
 * The name of a day's head: what it shows, in its order, then the whole day. A name that starts with the visible
 * words is what a voice user says to press it (WCAG 2.5.3, axe `label-content-name-mismatch`).
 */
function headLabel(shown: readonly (string | undefined)[], label: string, t: T): string {
  return t('calendar.head_label', { shown: shown.filter(isText).join(' '), label });
}

/**
 * The parts a head shows, each in an element of its own: in a browser every part but the last ends with a space, so
 * the text of the page reads "Sat 2 24" as the name does, not "Sat224" (axe joins the text nodes as they are). A phone
 * reads the name only, and keeps its centred parts without the space.
 */
function spaced<Parts extends readonly (string | undefined)[]>(parts: Parts): Parts {
  if (Platform.OS !== 'web') return parts;
  const last = parts.findLastIndex(isText);
  return parts.map((part, index) => (isText(part) && index < last ? `${part} ` : part)) as never;
}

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
  const isOff = isDayOff(day, workDays);
  const isToday = day === today;
  const hijri = showsHijri ? format.hijriDayOfMonth(day) : undefined;
  const parts = [
    format.weekday(day, { isShort: isCompact }),
    format.dayOfMonth(day),
    hijri,
    isOff && !isCompact ? t('calendar.day_off') : undefined,
  ] as const;
  const label = headLabel(parts, controls.dayLabel(day), t);
  const [weekday, dayNumber, hijriShown, offShown] = spaced(parts);
  return (
    <CalendarDayButton
      label={label}
      isToday={isToday}
      isDisabled={view === 'day'}
      onPress={() => {
        onChangeAnchor(day);
        onChangeView('day');
      }}
      style={styles.head}
      testID={`head-${day}`}
    >
      {isOff && <DayOffShade testID={`off-head-${day}`} />}
      <Text variant="caption" color="muted">
        {weekday}
      </Text>
      <View style={[styles.dayNumber, isToday && { backgroundColor: colors.accent }]}>
        <Text variant="label" style={isToday ? { color: colors.onAccent } : undefined}>
          {dayNumber}
        </Text>
      </View>
      {hijriShown !== undefined && (
        <Text variant="caption" color="muted" testID={`hijri-${day}`}>
          {hijriShown}
        </Text>
      )}
      {offShown !== undefined && (
        <Text variant="caption" color="muted">
          {offShown}
        </Text>
      )}
    </CalendarDayButton>
  );
}

/**
 * The shade of a day off, under what the day shows. `border` at half strength: the muted text over it stays at 4.5:1
 * or more in the four themes, where `border` itself is too dark under the high-contrast ones. The day is also said.
 */
function DayOffShade({ testID }: { testID: string }) {
  const { colors } = useTheme();
  return (
    <View
      accessible={false}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.shade, { backgroundColor: colors.border }]}
      testID={testID}
    />
  );
}

// ── Day, 3 days, week ───────────────────────────────────────────────────────────────────────────────────────────────

const GUTTER = 56;

function TimeGrid(controls: EntryControls) {
  const { view, days, entries, zone, format, now, workDays, renderDayOverlay } = controls;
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
  // The line of now stands on the calendar day of the clock, not the user-day: at 02:30 it is on the new day's column
  // even while "today" is still yesterday until Fajr (D-037).
  const { nowDay, nowMinutes } = useMemo(() => {
    const { hour, minute } = toLocal(now, zone);
    return { nowDay: isoDate(localDateOf(now, zone)) as Day, nowMinutes: hour * 60 + minute };
  }, [now, zone]);
  // The all-day lane lists every entry of the day view. In 3 days and a week it lists `ALL_DAY_LIMIT` a day, and "+N"
  // opens the whole lane where it is, until other days show.
  const daysShown = days.join();
  const [lane, setLane] = useState({ days: daysShown, isOpen: false });
  if (lane.days !== daysShown) setLane({ days: daysShown, isOpen: false });
  const isLaneOpen = view === 'day' || (lane.days === daysShown && lane.isOpen);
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
  const canClose =
    view !== 'day' && isLaneOpen && perDay.some(({ allDay }) => allDay.length > ALL_DAY_LIMIT);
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
            {canClose && (
              <CalendarDayButton
                label={t('calendar.fewer')}
                onPress={() => {
                  setLane({ days: daysShown, isOpen: false });
                }}
                style={styles.more}
                testID="all-day-fewer"
              >
                <Text variant="caption" color="muted">
                  {t('calendar.fewer')}
                </Text>
              </CalendarDayButton>
            )}
          </View>
          {perDay.map(({ day, allDay }) => {
            const { shown, more } = isLaneOpen
              ? { shown: allDay, more: 0 }
              : monthCell(allDay, ALL_DAY_LIMIT);
            return (
              <View key={day} style={[styles.column, styles.lane]} testID={`all-day-${day}`}>
                {isDayOff(day, workDays) && <DayOffShade testID={`off-all-day-${day}`} />}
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
                    label={t('calendar.more_show_label', { count: more })}
                    onPress={() => {
                      setLane({ days: daysShown, isOpen: true });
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
              ]}
            >
              {isDayOff(day, workDays) && <DayOffShade testID={`off-day-${day}`} />}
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
              {day === nowDay && (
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

function More({
  count,
  label,
  onPress,
  testID,
}: {
  count: number;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  const { t } = useI18n();
  return (
    <CalendarDayButton label={label} onPress={onPress} style={styles.more} testID={testID}>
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
  const { t } = useI18n();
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
  const label = controls.dayLabel;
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
            const parts = [
              format.dayOfMonth(day),
              showsHijri ? format.hijriDayOfMonth(day) : undefined,
            ] as const;
            const [dayNumber, hijri] = spaced(parts);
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
                style={[styles.column, styles.cell, { borderColor: colors.border }]}
              >
                {isDayOff(day, workDays) && <DayOffShade testID={`off-cell-${day}`} />}
                <CalendarDayButton
                  label={headLabel(parts, label(day), t)}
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
                      {dayNumber}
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
                    label={t('calendar.more_label', { count: more })}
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
  shade: { opacity: 0.5 },
  grip: { width: 16, height: 2, borderRadius: 1, opacity: 0.6 },
  nowLine: { position: 'absolute', start: 0, end: 0, height: 2 },
  more: { paddingHorizontal: SPACING.xs, minHeight: 24, justifyContent: 'center' },
  cell: { minHeight: 96, borderWidth: StyleSheet.hairlineWidth, padding: 2, gap: 2 },
  cellHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  empty: { textAlign: 'center', padding: SPACING.md },
});
