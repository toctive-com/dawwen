// SPDX-License-Identifier: AGPL-3.0-only
// A month of days, the Hijri date under the Gregorian one, and optionally a time (docs/design-system.md).
import { type Day, type Format, parseWallTime, type WallTime } from '@dawwen/i18n';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  type AccessibilityActionEvent,
  Platform,
  Pressable,
  type Role,
  StyleSheet,
  View,
} from 'react-native';
import {
  addDays,
  addMonths,
  clampDay,
  DEFAULT_WEEK_START,
  firstOfMonth,
  isSameMonth,
  monthWeeks,
  startOfWeek,
  type Weekday,
  weekdayOf,
} from '../calendar.js';
import { directionProps, useDirection } from '../direction.js';
import { FOCUS_INSIDE } from '../focus.js';
import { Icon } from '../icons/icon.js';
import { useAccent, useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { IconButton } from './button.js';
import { SegmentedControl } from './segmented-control.js';
import { Text } from './text.js';

export interface DateTimePickerLabels {
  previousMonth: string;
  nextMonth: string;
  /** Said after a day that is not a workday, such as "يوم أجازة". The shading alone says nothing to a screen reader. */
  dayOff: string;
  /** Said after today's date. */
  today: string;
}

export interface TimeLabels {
  hour: string;
  minute: string;
  /** The question of ص and م, such as "الصبح ولا بالليل". */
  dayPeriod: string;
}

interface DateProps {
  /** What the date is for, such as "ميعاد التسليم". Screen readers say it for the grid of days. */
  label: string;
  /** From `createFormat()` of the reader: the language, the digits and the 12 or 24 hour clock. */
  format: Format;
  labels: DateTimePickerLabels;
  day: Day;
  onChangeDay: (day: Day) => void;
  /** Marked with a ring. The app knows it from its clock and the reader's zone and day start. */
  today?: Day | undefined;
  /** `time_prefs.week_start`: Saturday by default in every language (D-036). */
  weekStart?: Weekday;
  /** `weekend_days` of `effectiveWorkWeek()`: only shaded, and still chosen like any other day (D-097). None by default. */
  weekendDays?: readonly number[];
  /** The first and the last day that can be chosen. */
  min?: Day | undefined;
  max?: Day | undefined;
  testID?: string;
}

interface TimeProps {
  /** A time on the clock, `15:30`, which the app turns into a moment with the reader's zone. */
  time: WallTime;
  onChangeTime: (time: WallTime) => void;
  timeLabels: TimeLabels;
  /** The minutes jump by this much. */
  minuteStep?: number;
}

export type DateTimePickerProps = DateProps &
  (TimeProps | { [Key in keyof TimeProps]?: undefined });

// Only what this file needs: the types of a browser are not there, because phones run this package too.
interface KeyEvent {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  preventDefault: () => void;
}

const NO_DAYS: readonly number[] = [];

/**
 * Props for a view that handles keys in a browser. Keys with Alt, Ctrl or Cmd are left alone: the browser goes back with
 * Alt and an arrow, and the others belong to shortcuts.
 */
const webKeys = (onKey: (event: KeyEvent) => void): object =>
  Platform.OS === 'web'
    ? {
        onKeyDown: (event: KeyEvent) => {
          if (!event.altKey && !event.ctrlKey && !event.metaKey) onKey(event);
        },
      }
    : {};

/**
 * A day in the grid. React Native has no such role, but browsers need it for `aria-selected`. Phones say a button and
 * "selected".
 */
const DAY_ROLE = (Platform.OS === 'web' ? 'gridcell' : 'button') as Role;

/** Tab stops at one day only, and the arrows move between them. Phones have no such rule. */
const tabStop = (isStop: boolean): object =>
  Platform.OS === 'web' ? { tabIndex: isStop ? 0 : -1 } : {};

/** A month of days with the Gregorian date first and the Hijri one under it, and a time when `onChangeTime` is given. */
export function DateTimePicker(props: DateTimePickerProps) {
  const { format, labels, day, onChangeDay, today, min, max, testID } = props;
  const { weekStart = DEFAULT_WEEK_START, weekendDays = NO_DAYS } = props;
  const { colors } = useTheme();
  const { accent, onAccent } = useAccent();
  const direction = useDirection();

  const [shown, setShown] = useState(() => firstOfMonth(day));
  const [focused, setFocused] = useState(day);
  // Another part of the screen, such as a chip for tomorrow, can choose a day in another month.
  const [seen, setSeen] = useState(day);
  if (seen !== day) {
    setSeen(day);
    setShown(firstOfMonth(day));
    setFocused(day);
  }

  const cells = useRef(new Map<Day, ComponentRef<typeof Pressable>>());
  // The keyboard moved to this day: give it the focus once it is on the screen.
  const [moved, setMoved] = useState<{ to: Day }>();
  useEffect(() => {
    if (moved) (cells.current.get(moved.to) as { focus?: () => void } | undefined)?.focus?.();
  }, [moved]);

  const isAllowed = (candidate: Day) => clampDay(candidate, min, max) === candidate;
  const choose = (candidate: Day) => {
    setFocused(candidate);
    if (candidate !== day && isAllowed(candidate)) onChangeDay(candidate);
  };
  const moveTo = (target: Day) => {
    const next = clampDay(target, min, max);
    setMoved({ to: next });
    setFocused(next);
    setShown(firstOfMonth(next));
  };
  const turnMonth = (count: number) => {
    setShown(addMonths(shown, count));
  };

  // The day that Tab reaches: the one the arrows left, or the chosen one, or the first that can be chosen.
  const stop = isSameMonth(focused, shown)
    ? focused
    : isSameMonth(day, shown)
      ? day
      : clampDay(shown, min, max);

  const forward = direction === 'ltr' ? 'ArrowRight' : 'ArrowLeft';
  const back = direction === 'ltr' ? 'ArrowLeft' : 'ArrowRight';
  const onGridKey = (event: KeyEvent) => {
    const from = stop;
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      choose(from);
      return;
    }
    const weekFirst = startOfWeek(from, weekStart);
    const target = {
      [forward]: () => addDays(from, 1),
      [back]: () => addDays(from, -1),
      ArrowDown: () => addDays(from, 7),
      ArrowUp: () => addDays(from, -7),
      Home: () => weekFirst,
      End: () => addDays(weekFirst, 6),
      PageDown: () => addMonths(from, event.shiftKey ? 12 : 1),
      PageUp: () => addMonths(from, event.shiftKey ? -12 : -1),
    }[event.key];
    if (!target) return;
    event.preventDefault(); // the page would scroll
    moveTo(target());
  };

  const weeks = monthWeeks(shown, weekStart);
  const lastShown = addDays(addMonths(shown, 1), -1);
  const hijri = [format.hijriMonth(shown), format.hijriMonth(lastShown)];
  const hijriTitle = hijri[0] === hijri[1] ? hijri[0] : hijri.filter(Boolean).join(' – ');
  const isOff = (candidate: Day) => weekendDays.includes(weekdayOf(candidate));
  const headerDays = Array.from({ length: 7 }, (_, index) =>
    addDays(startOfWeek(shown, weekStart), index),
  );
  const chosenHijri = format.hijriDate(day);

  return (
    <View testID={testID} style={styles.picker}>
      <View style={styles.header}>
        <IconButton
          icon="chevron-left"
          label={labels.previousMonth}
          isDisabled={min !== undefined && shown <= min}
          onPress={() => {
            turnMonth(-1);
          }}
        />
        <View aria-live="polite" style={styles.title}>
          <Text variant="heading" style={styles.centered}>
            {format.month(shown)}
          </Text>
          {hijriTitle && (
            <Text variant="caption" color="muted" style={styles.centered}>
              {hijriTitle}
            </Text>
          )}
        </View>
        <IconButton
          icon="chevron-right"
          label={labels.nextMonth}
          isDisabled={max !== undefined && lastShown >= max}
          onPress={() => {
            turnMonth(1);
          }}
        />
      </View>

      <View role="grid" aria-label={props.label} {...webKeys(onGridKey)} style={styles.grid}>
        <View role="row" style={styles.week}>
          {headerDays.map((headerDay) => (
            <View
              key={headerDay}
              role="columnheader"
              aria-label={format.weekday(headerDay)}
              style={[styles.cell, isOff(headerDay) && { backgroundColor: colors.border }]}
            >
              <Text variant="caption" color="muted" style={styles.centered}>
                {format.weekday(headerDay, { isShort: true })}
              </Text>
            </View>
          ))}
        </View>
        {weeks.map((week, row) => (
          <View key={week.find(Boolean) ?? row} role="row" style={styles.week}>
            {week.map((cell, column) => {
              if (cell === undefined) {
                // Browsers need a cell in each place of a row; phones skip an empty view.
                return (
                  <View
                    key={column}
                    {...(Platform.OS === 'web' && { role: DAY_ROLE })}
                    style={styles.cell}
                  />
                );
              }
              const isChosen = cell === day;
              const isToday = cell === today;
              const isDisabled = !isAllowed(cell);
              const off = isOff(cell);
              const hijriDay = format.hijriDayOfMonth(cell);
              const said = [
                format.date(cell, { year: true }),
                format.hijriDate(cell),
                isToday ? labels.today : undefined,
                off ? labels.dayOff : undefined,
              ].filter((part) => part !== undefined);
              const textColor = isChosen ? onAccent : colors.text;
              // What shows is behind the button, so that the button's name is the whole date: screen readers would
              // read "19 10" from what shows, and browsers require the name to contain the visible text (WCAG 2.5.3).
              return (
                <View
                  key={cell}
                  style={[
                    styles.cell,
                    styles.day,
                    off && { backgroundColor: colors.border },
                    isChosen && { backgroundColor: accent },
                    isToday && !isChosen && { borderColor: accent },
                    isDisabled && styles.faded,
                  ]}
                >
                  <View aria-hidden importantForAccessibility="no-hide-descendants">
                    <Text variant="label" style={[styles.centered, { color: textColor }]}>
                      {format.dayOfMonth(cell)}
                    </Text>
                    {hijriDay && (
                      <Text
                        variant="caption"
                        style={[styles.centered, { color: isChosen ? onAccent : colors.muted }]}
                      >
                        {hijriDay}
                      </Text>
                    )}
                  </View>
                  <Pressable
                    ref={(node) => {
                      if (node) cells.current.set(cell, node);
                      else cells.current.delete(cell);
                    }}
                    role={DAY_ROLE}
                    aria-label={format.phrases(said)}
                    aria-selected={isChosen}
                    aria-disabled={isDisabled}
                    disabled={isDisabled}
                    {...tabStop(cell === stop)}
                    onPress={() => {
                      choose(cell);
                    }}
                    style={({ pressed }) => [
                      styles.press,
                      pressed && { backgroundColor: colors.text, opacity: 0.12 },
                    ]}
                  />
                </View>
              );
            })}
          </View>
        ))}
      </View>

      <View style={styles.chosen}>
        <Text variant="label">{format.date(day, { year: true })}</Text>
        {chosenHijri && (
          <Text variant="caption" color="muted">
            {chosenHijri}
          </Text>
        )}
      </View>

      {props.onChangeTime && (
        <TimePicker
          format={format}
          time={props.time}
          onChangeTime={props.onChangeTime}
          timeLabels={props.timeLabels}
          minuteStep={props.minuteStep ?? 5}
        />
      )}
    </View>
  );
}

const pad = (value: number) => String(value).padStart(2, '0');
const wall = (hour: number, minute: number) => `${pad(hour)}:${pad(minute)}` as WallTime;

/** The next multiple of `step` after `minute`, or the one before it, around the hour. */
function stepMinute(minute: number, step: number, by: 1 | -1): number {
  const next =
    by === 1 ? Math.floor(minute / step + 1) * step : Math.ceil(minute / step - 1) * step;
  return (next + 60) % 60;
}

export type TimePickerProps = Pick<DateProps, 'format'> & TimeProps & { testID?: string };

/** The hour and the minutes of a time without a day, such as the time of the morning brief. */
export function TimePicker({
  format,
  time,
  onChangeTime,
  timeLabels,
  minuteStep = 5,
  testID,
}: TimePickerProps) {
  const [hour, minute] = parseWallTime(time);
  const is12 = format.clock === 12;
  const isPm = hour >= 12;
  const said = format.wallTime(time);
  const setHour = (by: 1 | -1) => {
    if (!is12) {
      onChangeTime(wall((hour + by + 24) % 24, minute));
      return;
    }
    // Around the face of the clock: ص stays ص.
    const next = (((hour % 12) + by + 12) % 12) + (isPm ? 12 : 0);
    onChangeTime(wall(next, minute));
  };
  return (
    <View style={styles.time} testID={testID}>
      {/* The hour stands left of the minutes in Arabic too, as in "3:30 م". */}
      <View {...directionProps('ltr')} style={[styles.clock, directionProps('ltr').style]}>
        <Spinner
          label={timeLabels.hour}
          text={
            is12 ? format.number(hour % 12 || 12) : format.number(hour, { minimumIntegerDigits: 2 })
          }
          said={said}
          now={is12 ? hour % 12 || 12 : hour}
          range={is12 ? [1, 12] : [0, 23]}
          onStep={setHour}
        />
        <Text variant="title" aria-hidden>
          :
        </Text>
        <Spinner
          label={timeLabels.minute}
          text={format.number(minute, { minimumIntegerDigits: 2 })}
          said={said}
          now={minute}
          range={[0, 59]}
          onStep={(by) => {
            onChangeTime(wall(hour, stepMinute(minute, minuteStep, by)));
          }}
        />
      </View>
      {is12 && (
        <View style={styles.period}>
          <SegmentedControl
            label={timeLabels.dayPeriod}
            options={[
              { value: 'am', label: format.dayPeriod(0) },
              { value: 'pm', label: format.dayPeriod(12) },
            ]}
            value={isPm ? 'pm' : 'am'}
            onChange={(period) => {
              onChangeTime(wall((hour % 12) + (period === 'pm' ? 12 : 0), minute));
            }}
          />
        </View>
      )}
    </View>
  );
}

/**
 * A number that goes up and down. Screen readers and keyboards use the number itself; the arrows above and below it are
 * for fingers and the mouse only, so screen readers skip them.
 */
function Spinner({
  label,
  text,
  said,
  now,
  range,
  onStep,
}: {
  label: string;
  text: string;
  /** The whole time, which is what a screen reader should say. */
  said: string;
  now: number;
  range: [number, number];
  onStep: (by: 1 | -1) => void;
}) {
  const { colors } = useTheme();
  const arrow = (by: 1 | -1) => (
    <Pressable
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      focusable={false}
      {...tabStop(false)}
      onPress={() => {
        onStep(by);
      }}
      style={({ pressed }) => [styles.arrow, pressed && styles.faded]}
    >
      <Icon name={by === 1 ? 'chevron-up' : 'chevron-down'} />
    </Pressable>
  );
  return (
    <View style={styles.spinner}>
      {arrow(1)}
      <View
        role="spinbutton"
        accessible
        aria-label={label}
        aria-valuemin={range[0]}
        aria-valuemax={range[1]}
        aria-valuenow={now}
        aria-valuetext={said}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }: AccessibilityActionEvent) => {
          onStep(nativeEvent.actionName === 'increment' ? 1 : -1);
        }}
        {...tabStop(true)}
        {...webKeys((event) => {
          const by = ({ ArrowUp: 1, ArrowDown: -1 } as const)[event.key as 'ArrowUp'];
          if (by === undefined) return;
          event.preventDefault();
          onStep(by);
        })}
        style={[styles.number, { borderColor: colors.control }]}
      >
        <Text variant="title" style={styles.centered}>
          {text}
        </Text>
      </View>
      {arrow(-1)}
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { gap: SPACING.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  title: { flex: 1, alignItems: 'center' },
  centered: { textAlign: 'center' },
  grid: { gap: 2 },
  week: { flexDirection: 'row', gap: 2 },
  cell: {
    flex: 1,
    minWidth: 0,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
  },
  day: {
    minHeight: 52,
    paddingVertical: 2,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  press: { ...StyleSheet.absoluteFill, ...FOCUS_INSIDE, borderRadius: RADII.sm },
  chosen: { alignItems: 'center', gap: 2 },
  time: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.lg,
  },
  // A time has the direction of its digits in both languages.
  clock: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  period: { minWidth: 120 },
  spinner: { alignItems: 'center' },
  arrow: { width: 48, height: 40, alignItems: 'center', justifyContent: 'center' },
  number: {
    minWidth: 64,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: RADII.md,
  },
  faded: { opacity: 0.6 },
});
