// SPDX-License-Identifier: AGPL-3.0-only
// The trial of T4.5-07 (docs/spikes/calendar.md): a week and a timeline from our own views, in both directions.
// Drag a block to another day or hour. Not the calendar of the app; that is T4.5-09.
import { createFormat, type Day, directionOfText } from '@dawwen/i18n';
import {
  type Weekday,
  RADII,
  SPACING,
  Text,
  addDays,
  textAlignOf,
  useDirection,
  useTheme,
} from '@dawwen/ui';
import { Redirect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { PanResponder, ScrollView, StyleSheet, View } from 'react-native';
import { useLanguageSetting } from '../../src/i18n';
import {
  barSpan,
  daysMoved,
  type Hours,
  type Minutes,
  minutesMoved,
  slotBox,
  weekOf,
} from '../../src/time-grid';

const WEEK_START: Weekday = 6;
/** Friday and Saturday off, as in 05 F4.5 AC 3. */
const DAYS_OFF: readonly Weekday[] = [5, 6];
const HOURS: Hours = { first: 8, last: 20, height: 48 };
const SHOWN: Day = '2026-12-28';
const TIMELINE_DAYS = 28;

interface Block {
  id: string;
  name: string;
  day: Day;
  start: Minutes;
  end: Minutes;
}

const BLOCKS: Block[] = [
  { id: 'supplier', name: 'مقابلة المورد', day: '2026-12-26', start: 9 * 60, end: 10 * 60 },
  { id: 'review', name: 'Review with Hassan', day: '2026-12-27', start: 11 * 60, end: 12.5 * 60 },
  { id: 'stock', name: 'جرد المخزن', day: '2026-12-28', start: 14 * 60, end: 16 * 60 },
];

const PROJECTS = [
  { id: 'branch', name: 'فرع المعادي', start: '2026-12-29' as Day, end: '2027-01-12' as Day },
  { id: 'menu', name: 'New menu', start: '2026-12-20' as Day, end: '2027-01-02' as Day },
];

export default function CalendarScreen() {
  if (!__DEV__) return <Redirect href="/today" />;
  return <Calendar />;
}

function Calendar() {
  const { locale } = useLanguageSetting();
  const format = useMemo(() => createFormat({ locale, timeZone: 'Africa/Cairo' }), [locale]);
  const { colors } = useTheme();
  const [blocks, setBlocks] = useState(BLOCKS);
  const [columnWidth, setColumnWidth] = useState(0);
  const days = weekOf(SHOWN, WEEK_START);
  const isOff = (day: Day) =>
    DAYS_OFF.includes(new Date(`${day}T00:00:00Z`).getUTCDay() as Weekday);
  // The same function in every render, so that a block keeps its responder while it is dragged.
  const move = useCallback((id: string, dayCount: number, minutes: Minutes) => {
    setBlocks((all) =>
      all.map((block) =>
        block.id === id
          ? {
              ...block,
              day: addDays(block.day, dayCount),
              start: block.start + minutes,
              end: block.end + minutes,
            }
          : block,
      ),
    );
  }, []);
  const shade = { backgroundColor: colors.border };

  return (
    <ScrollView testID="calendar" contentContainerStyle={styles.page}>
      <View style={styles.row}>
        <View style={styles.gutter} />
        {days.map((day) => (
          <View
            key={day}
            testID={`head-${day}`}
            style={[styles.column, styles.head, isOff(day) && shade]}
          >
            <Text variant="caption" color="muted">
              {format.weekday(day, { isShort: true })}
            </Text>
            <Text variant="label">{format.dayOfMonth(day)}</Text>
            <Text variant="caption" color="muted">
              {format.hijriDayOfMonth(day) ?? ''}
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.row}>
        <View style={styles.gutter}>
          {Array.from({ length: HOURS.last - HOURS.first }, (_, index) => (
            <Text key={index} variant="caption" color="muted" style={{ height: HOURS.height }}>
              {`${String(HOURS.first + index).padStart(2, '0')}:00`}
            </Text>
          ))}
        </View>
        {days.map((day, index) => (
          <View
            key={day}
            testID={`day-${day}`}
            {...(index === 0 && {
              onLayout: (event: { nativeEvent: { layout: { width: number } } }) => {
                setColumnWidth(event.nativeEvent.layout.width);
              },
            })}
            style={[
              styles.column,
              { height: (HOURS.last - HOURS.first) * HOURS.height, borderColor: colors.border },
              styles.lines,
              isOff(day) && shade,
            ]}
          >
            {blocks
              .filter((block) => block.day === day)
              .map((block) => (
                <Movable
                  key={block.id}
                  block={block}
                  columnWidth={columnWidth}
                  time={`${format.dayOfMonth(block.day)} ${clock(block.start)}–${clock(block.end)}`}
                  onMove={move}
                />
              ))}
          </View>
        ))}
      </View>

      <Text variant="heading" isHeading>
        {PROJECTS_HEADING[locale]}
      </Text>
      {PROJECTS.map((project) => {
        const span = barSpan(project.start, project.end, days[0] ?? SHOWN, TIMELINE_DAYS);
        return (
          <View key={project.id} style={styles.track}>
            {span && (
              <View
                testID={`bar-${project.id}`}
                style={[
                  styles.bar,
                  { start: span.start, width: span.width, backgroundColor: colors.accent },
                ]}
              >
                <Text variant="caption" numberOfLines={1} style={{ color: colors.onAccent }}>
                  {project.name}
                </Text>
              </View>
            )}
          </View>
        );
      })}
      <Text variant="caption" color="muted">
        {`${format.date(days[0] ?? SHOWN)} – ${format.date(addDays(days[0] ?? SHOWN, TIMELINE_DAYS - 1))}`}
      </Text>
    </ScrollView>
  );
}

const clock = (minutes: Minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

interface MovableProps {
  block: Block;
  columnWidth: number;
  time: string;
  onMove: (id: string, days: number, minutes: Minutes) => void;
}

/** A block that a finger or a mouse drags, and that a screen reader moves by actions (WCAG 2.5.7). */
function Movable({ block, columnWidth, time, onMove }: MovableProps) {
  const direction = useDirection();
  const { colors } = useTheme();
  const [shift, setShift] = useState({ dx: 0, dy: 0 });
  // Made again only when the width or the direction changes, which does not happen during a drag.
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderMove: (_, { dx, dy }) => {
          setShift({ dx, dy });
        },
        onPanResponderRelease: (_, { dx, dy }) => {
          setShift({ dx: 0, dy: 0 });
          const dayCount = daysMoved(dx, columnWidth, direction);
          const minutes = minutesMoved(dy, HOURS.height);
          if (dayCount !== 0 || minutes !== 0) onMove(block.id, dayCount, minutes);
        },
        onPanResponderTerminate: () => {
          setShift({ dx: 0, dy: 0 });
        },
      }),
    [block.id, columnWidth, direction, onMove],
  );
  const box = slotBox(block.start, block.end, HOURS);
  const label = direction === 'rtl' ? ACTIONS.ar : ACTIONS.en;
  return (
    <View
      testID={`block-${block.id}`}
      accessible
      aria-label={`${block.name}, ${time}`}
      accessibilityActions={[
        { name: 'later', label: label.later },
        { name: 'earlier', label: label.earlier },
      ]}
      onAccessibilityAction={(event) => {
        onMove(block.id, event.nativeEvent.actionName === 'later' ? 1 : -1, 0);
      }}
      {...responder.panHandlers}
      style={[
        styles.block,
        box,
        { backgroundColor: colors.accent },
        // The screen measures from left to right, whatever the language: no mirror here.
        { transform: [{ translateX: shift.dx }, { translateY: shift.dy }] },
      ]}
    >
      <Text
        variant="caption"
        numberOfLines={2}
        style={{
          color: colors.onAccent,
          // An English title starts on the left also in Arabic (docs/spikes/RTL.md, rule 5).
          textAlign: textAlignOf(directionOfText(block.name, direction), direction),
        }}
      >
        {block.name}
      </Text>
    </View>
  );
}

const PROJECTS_HEADING = { ar: 'المشاريع', en: 'Projects' };

const ACTIONS = {
  ar: { later: 'انقله يوم لقدام', earlier: 'رجّعه يوم' },
  en: { later: 'Move one day later', earlier: 'Move one day earlier' },
};

const styles = StyleSheet.create({
  page: { padding: SPACING.md, gap: SPACING.sm },
  // A row puts its first child at the start side: on the right in Arabic.
  row: { flexDirection: 'row' },
  gutter: { width: 48 },
  column: { flex: 1 },
  head: { alignItems: 'center', paddingVertical: SPACING.xs },
  lines: { borderStartWidth: StyleSheet.hairlineWidth },
  block: {
    position: 'absolute',
    start: 2,
    end: 2,
    borderRadius: RADII.sm,
    padding: SPACING.xs,
  },
  track: { height: 32, justifyContent: 'center' },
  bar: { position: 'absolute', height: 24, borderRadius: RADII.sm, paddingHorizontal: SPACING.xs },
});
