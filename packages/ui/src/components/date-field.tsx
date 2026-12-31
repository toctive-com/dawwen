// SPDX-License-Identifier: AGPL-3.0-only
// The date chip and its editor (F2.4 Behavior 6, T2.4-11): a chip that shows the date and how it was said, which opens
// the quick chips of `core/time` and the month of `DateTimePicker`. A phone opens it in a `Sheet`, a wider window in a
// `Popover` at the chip (D-100). Nothing is saved before "Done"; Back, Esc and ✕ keep the old date.
import type { Day, Format, WallTime } from '@dawwen/i18n';
import { type ComponentRef, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { opensProps } from '../accessibility.js';
import type { Weekday } from '../calendar.js';
import { useDirection } from '../direction.js';
import { FOCUS_INSIDE } from '../focus.js';
import { Icon } from '../icons/icon.js';
import { useWindowClass } from '../layout.js';
import { useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { Button } from './button.js';
import { Chip } from './chip.js';
import { DateTimePicker, type DateTimePickerLabels, type TimeLabels } from './date-time-picker.js';
import { type Anchor, Popover } from './popover.js';
import { Sheet } from './sheet.js';
import { Text } from './text.js';

/** A day and maybe a time on the clock of the reader's zone. The app turns it into `due_at` or `due_date`. */
export interface DateValue {
  day: Day;
  time: WallTime | null;
}

/**
 * What the editor holds: the day and time, and the key of the quick chip that put them there. Several chips can land
 * on the same day («بكرة» and «آخر الأسبوع» on a Thursday), so the pressed chip is kept, not found again by its day.
 * Changing the day or the time by hand clears it.
 */
export interface DateDraft extends DateValue {
  quick: string | null;
}

/** A quick chip, such as «بعد الضهر», with the day that `core/time` `quickDates()` resolved for it. */
export interface QuickDateOption {
  key: string;
  label: string;
  value: DateValue;
}

/** `dateFieldTexts()` of `@dawwen/i18n` gives all of them. */
export interface DateFieldLabels {
  /** The chip without a date. */
  none: string;
  /** The name of the row of quick chips. */
  quick: string;
  addTime: string;
  removeTime: string;
  clear: string;
  done: string;
  close: string;
  picker: DateTimePickerLabels;
  time: TimeLabels;
}

const isSame = (a: DateValue | null, b: DateValue | null) =>
  a?.day === b?.day && (a?.time ?? null) === (b?.time ?? null);

/**
 * The quick chip a saved value came from, while it still holds: `quick` is resolved at render time, so a «بكرة» saved
 * yesterday no longer matches and the chip falls back to the near-day word of `dateChipText()`. Pass its label as
 * `relative`.
 */
export const currentQuick = (
  quick: readonly QuickDateOption[],
  key: string | null | undefined,
  value: DateValue | null,
): QuickDateOption | null =>
  (value && quick.find((option) => option.key === key && isSame(option.value, value))) ?? null;

export interface DateChipProps {
  /** The field, such as «ميعاد التسليم». Screen readers say it before the date. */
  label: string;
  /** From `dateChipText()`: «الجمعة، 15 يناير · آخر الأسبوع». Null: no date yet. */
  text: string | null;
  /** The secondary line, such as the Hijri date «5 رجب 1448 هـ», when the reader wants it. */
  secondary?: string | null | undefined;
  /** What the chip says without a date. */
  noneLabel: string;
  onPress: () => void;
  /** Whether its editor is open. */
  opens?: boolean;
  testID?: string;
}

/** A date that can be pressed to change it. */
export function DateChip({
  label,
  text,
  secondary,
  noneLabel,
  onPress,
  opens,
  testID,
}: DateChipProps) {
  const { colors } = useTheme();
  const comma = useDirection() === 'rtl' ? '، ' : ', ';
  const shown = text ?? noneLabel;
  // What shows is behind the button, whose name is the whole date: a browser would read the two lines as one word, and
  // requires the name to contain the visible text (WCAG 2.5.3). The same as a day of `DateTimePicker`.
  return (
    <View
      testID={testID}
      style={[styles.chip, { backgroundColor: colors.surface, borderColor: colors.control }]}
    >
      <View aria-hidden importantForAccessibility="no-hide-descendants" style={styles.content}>
        <Icon name="calendar" size={16} color={text ? colors.text : colors.muted} />
        <View style={styles.lines}>
          <Text variant="label" color={text ? 'text' : 'muted'}>
            {shown}
          </Text>
          {text && secondary ? (
            <Text variant="caption" color="muted">
              {secondary}
            </Text>
          ) : null}
        </View>
      </View>
      <Pressable
        role="button"
        aria-label={[label, shown, text ? secondary : null].filter(Boolean).join(comma)}
        {...opensProps(opens)}
        onPress={onPress}
        style={({ pressed }) => [
          styles.press,
          pressed && { backgroundColor: colors.text, opacity: 0.12 },
        ]}
      />
    </View>
  );
}

export interface DateEditorProps {
  /** What the date is for; screen readers say it for the grid of days. */
  label: string;
  format: Format;
  labels: DateFieldLabels;
  value: DateDraft;
  onChange: (value: DateDraft) => void;
  /** In the order to show; a chip that `quickDates()` could not resolve is not there. */
  quick: readonly QuickDateOption[];
  today?: Day | undefined;
  /** `time_prefs.week_start` (D-036). */
  weekStart?: Weekday | undefined;
  /** Only shaded (D-097). */
  weekendDays?: readonly number[] | undefined;
  min?: Day | undefined;
  /** The time a day gets when "Add time" is pressed. */
  defaultTime?: WallTime;
}

/** The quick chips, the month and the time: what the chip opens. */
export function DateEditor({
  label,
  format,
  labels,
  value,
  onChange,
  quick,
  today,
  weekStart,
  weekendDays,
  min,
  defaultTime = '09:00',
}: DateEditorProps) {
  const common = {
    label,
    format,
    labels: labels.picker,
    day: value.day,
    onChangeDay: (day: Day) => {
      onChange({ ...value, day, quick: null });
    },
    today,
    min,
    ...(weekStart !== undefined && { weekStart }),
    ...(weekendDays !== undefined && { weekendDays }),
  };
  return (
    <View style={styles.editor}>
      {quick.length > 0 && (
        <View role="group" aria-label={labels.quick} style={styles.quick}>
          {quick.map((option) => (
            <Chip
              key={option.key}
              label={option.label}
              isSelected={value.quick === option.key}
              onPress={() => {
                onChange({ ...option.value, quick: option.key });
              }}
              testID={`quick-${option.key}`}
            />
          ))}
        </View>
      )}
      {value.time === null ? (
        <DateTimePicker {...common} />
      ) : (
        <DateTimePicker
          {...common}
          time={value.time}
          timeLabels={labels.time}
          onChangeTime={(time) => {
            onChange({ ...value, time, quick: null });
          }}
        />
      )}
      <View style={styles.timeButton}>
        <Button
          kind="quiet"
          icon="clock"
          label={value.time === null ? labels.addTime : labels.removeTime}
          onPress={() => {
            onChange({ ...value, time: value.time === null ? defaultTime : null, quick: null });
          }}
        />
      </View>
    </View>
  );
}

export interface DateFieldProps extends Omit<DateEditorProps, 'value' | 'onChange'> {
  /** From `dateChipText()`, for the saved value. */
  text: string | null;
  secondary?: string | null | undefined;
  value: DateValue | null;
  /**
   * The key of the quick chip the saved value came from, as `onChange` gave it. It shows as chosen only while that
   * chip still resolves to the saved day and time: a «بكرة» saved yesterday is not today's «بكرة».
   */
  quickKey?: string | null | undefined;
  /** The reader's day: marked in the month, and the day the editor starts on without a date. */
  today: Day;
  /**
   * Called on "Done" with the new date, or null after "Clear". `quick` is the quick chip whose day and time were saved,
   * so that the chip can say «بعد الضهر» and the app can keep the phrase; null for a day chosen in the month.
   */
  onChange: (value: DateValue | null, quick: QuickDateOption | null) => void;
  testID?: string;
}

/** The chip, and the editor it opens. */
export function DateField(props: DateFieldProps) {
  const { label, labels, text, secondary, value, quickKey, onChange, today, testID, ...editor } =
    props;
  const isWide = useWindowClass() !== 'compact';
  const chip = useRef<ComponentRef<typeof View>>(null);
  const [isOpen, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor>();
  const [draft, setDraft] = useState<DateDraft>({ day: today, time: null, quick: null });
  const savedQuick = currentQuick(editor.quick, quickKey, value);

  const open = () => {
    setDraft(
      value
        ? { ...value, quick: savedQuick?.key ?? null }
        : { day: today, time: null, quick: null },
    );
    if (!isWide) {
      setOpen(true);
      return;
    }
    chip.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height });
      setOpen(true);
    });
  };
  const close = () => {
    setOpen(false);
  };
  const save = (next: DateDraft | null) => {
    setOpen(false);
    const option = next && (editor.quick.find(({ key }) => key === next.quick) ?? null);
    if (isSame(next, value) && (option?.key ?? null) === (savedQuick?.key ?? null)) return;
    onChange(next && { day: next.day, time: next.time }, option);
  };

  const content = (
    <DateEditor
      label={label}
      labels={labels}
      today={today}
      value={draft}
      onChange={setDraft}
      {...editor}
    />
  );
  const actions = (
    <View style={styles.actions}>
      {value !== null && (
        <Button
          kind="secondary"
          label={labels.clear}
          onPress={() => {
            save(null);
          }}
        />
      )}
      <Button
        label={labels.done}
        onPress={() => {
          save(draft);
        }}
        {...(testID && { testID: `${testID}-done` })}
      />
    </View>
  );

  return (
    <View testID={testID}>
      <View ref={chip} collapsable={false} style={styles.anchor}>
        <DateChip
          label={label}
          text={text}
          secondary={secondary}
          noneLabel={labels.none}
          opens={isOpen}
          onPress={open}
        />
      </View>
      {isWide ? (
        <Popover
          isOpen={isOpen}
          onClose={close}
          anchor={anchor}
          label={label}
          maxWidth={400}
          minWidth={340}
        >
          <ScrollView contentContainerStyle={styles.popover} keyboardShouldPersistTaps="handled">
            <View style={styles.head}>
              <Text variant="heading" isHeading style={styles.title}>
                {label}
              </Text>
            </View>
            {content}
            {actions}
          </ScrollView>
        </Popover>
      ) : (
        <Sheet
          isOpen={isOpen}
          onClose={close}
          title={label}
          closeLabel={labels.close}
          footer={actions}
        >
          {content}
        </Sheet>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: { alignSelf: 'flex-start' },
  chip: {
    minHeight: 48,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: RADII.md,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  lines: { flexShrink: 1 },
  press: { ...StyleSheet.absoluteFill, ...FOCUS_INSIDE, borderRadius: RADII.md },
  editor: { gap: SPACING.md },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  timeButton: { alignItems: 'center' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: SPACING.sm },
  popover: { padding: SPACING.lg, gap: SPACING.md },
  head: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1 },
});
