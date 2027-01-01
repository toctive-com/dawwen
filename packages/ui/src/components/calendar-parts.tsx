// SPDX-License-Identifier: AGPL-3.0-only
// The parts of a calendar that are pressed (E4 F4.5 Behavior 4, docs/spikes/calendar.md): a block or chip of an entry and
// the button of a day. The calendar of the app lays them out in its columns and moves them; here they get their look,
// their label for screen readers, their actions (WCAG 2.5.7) and, in a browser, their keys and right click.
import { directionOfText } from '@dawwen/i18n';
import { type ComponentRef, type ReactNode, type Ref, useImperativeHandle, useRef } from 'react';
import { Platform, Pressable, StyleSheet, type View, type ViewStyle } from 'react-native';
import { textAlignOf, useDirection } from '../direction.js';
import { type Colors, RADII, SPACING } from '../tokens.js';
import { useTheme } from '../theme.js';
import type { Anchor } from './popover.js';
import { Text } from './text.js';

/** The look of a kind of entry: a Dawwen event, a task of the day, a due, an event of another calendar. */
export type CalendarBlockKind = 'event' | 'task' | 'deadline' | 'external';

export function calendarBlockLook(kind: CalendarBlockKind, colors: Colors) {
  switch (kind) {
    case 'event':
      return { background: colors.accent, border: colors.accent, text: colors.onAccent };
    case 'task':
      return { background: colors.surface, border: colors.control, text: colors.text };
    case 'deadline':
      return { background: colors.surface, border: colors.warning, text: colors.warning };
    case 'external':
      return { background: colors.background, border: colors.muted, text: colors.text };
  }
}

/** What a key pressed on a focused block carries in a browser. */
export interface CalendarKey {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

/** What the calendar may do with a block: give it the keyboard focus, after a key moved it under another day. */
export interface CalendarBlockHandle {
  focus: () => void;
}

export interface CalendarBlockProps {
  ref?: Ref<CalendarBlockHandle>;
  kind: CalendarBlockKind;
  /** The title, as the owner wrote it: it takes the side of its own language. */
  title: string;
  /** A second line, such as "آخر الأسبوع". */
  detail?: string | undefined;
  /** What screen readers say: the title, what it is and when. */
  label: string;
  isDone?: boolean | undefined;
  /** One line, for the all-day lane and a month cell. */
  isCompact?: boolean | undefined;
  onPress: () => void;
  /** The menu of the block, where it belongs: at a long press, a right click, or the block for a key. */
  onOpenMenu: (anchor: Anchor) => void;
  /** The label of the menu, among the screen-reader actions. */
  menuLabel: string;
  /** The moves a drag makes, for screen readers (WCAG 2.5.7). */
  actions?: readonly { name: string; label: string }[];
  onAction?: (name: string) => void;
  /** A key on the focused block in a browser; true when it was used. The context-menu key opens the menu. */
  onKey?: (key: CalendarKey) => boolean;
  style?: ViewStyle | undefined;
  testID?: string;
}

/** A block of the time grid, or a chip of the all-day lane and the month: a tap opens it, a long press its menu. */
export function CalendarBlock({
  ref,
  kind,
  title,
  detail,
  label,
  isDone = false,
  isCompact = false,
  onPress,
  onOpenMenu,
  menuLabel,
  actions = [],
  onAction,
  onKey,
  style,
  testID,
}: CalendarBlockProps) {
  const { colors } = useTheme();
  const direction = useDirection();
  const own = useRef<ComponentRef<typeof View>>(null);
  useImperativeHandle(ref, () => ({ focus: () => own.current?.focus() }), []);
  const look = calendarBlockLook(kind, colors);
  const openHere = () => {
    own.current?.measureInWindow((x, y, width, height) => {
      onOpenMenu({ x, y, width, height });
    });
  };
  const web =
    Platform.OS === 'web'
      ? {
          onKeyDown: (event: CalendarKey & { preventDefault: () => void }) => {
            if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
              event.preventDefault();
              openHere();
            } else if (onKey?.(event)) {
              event.preventDefault(); // the page would scroll
            }
          },
          // A right click opens the menu of the block instead of the browser's.
          onContextMenu: (event: {
            preventDefault: () => void;
            nativeEvent: { pageX: number; pageY: number };
          }) => {
            event.preventDefault();
            const { pageX, pageY } = event.nativeEvent;
            if (pageX === 0 && pageY === 0) openHere();
            else onOpenMenu({ x: pageX, y: pageY, width: 0, height: 0 });
          },
        }
      : {};
  const textStyle = {
    color: look.text,
    textAlign: textAlignOf(directionOfText(title, direction), direction),
    ...(isDone && styles.doneText),
  };
  return (
    <Pressable
      ref={own}
      role="button"
      aria-label={label}
      onPress={onPress}
      onLongPress={openHere}
      accessibilityActions={[
        { name: 'activate', label },
        { name: 'longpress', label: menuLabel },
        ...actions,
      ]}
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (actionName === 'activate') onPress();
        else if (actionName === 'longpress') openHere();
        else onAction?.(actionName);
      }}
      {...(web as object)}
      style={({ pressed }) => [
        styles.block,
        { backgroundColor: look.background, borderColor: look.border },
        isCompact && styles.compact,
        isDone && styles.done,
        pressed && styles.pressed,
        style,
      ]}
      testID={testID}
    >
      <Text variant="caption" numberOfLines={isCompact ? 1 : 3} isContent style={textStyle}>
        {title}
      </Text>
      {detail !== undefined && !isCompact && (
        <Text variant="caption" style={{ color: look.text }}>
          {detail}
        </Text>
      )}
    </Pressable>
  );
}

export interface CalendarDayButtonProps {
  /** The whole day for screen readers: its date, whether it is off, how much it holds. */
  label: string;
  isToday?: boolean;
  isDisabled?: boolean;
  onPress: () => void;
  children: ReactNode;
  style?: ViewStyle | undefined;
  testID?: string;
}

/** The head of a day column or of a month cell, and "+N": it opens the day. */
export function CalendarDayButton({
  label,
  isToday = false,
  isDisabled = false,
  onPress,
  children,
  style,
  testID,
}: CalendarDayButtonProps) {
  return (
    <Pressable
      role="button"
      aria-label={label}
      aria-current={isToday ? 'date' : undefined}
      aria-disabled={isDisabled}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [styles.day, pressed && styles.pressed, style]}
      testID={testID}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: {
    flex: 1,
    borderRadius: RADII.sm,
    borderWidth: 1,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  compact: { flex: 0, minHeight: 24, justifyContent: 'center' },
  done: { opacity: 0.6 },
  doneText: { textDecorationLine: 'line-through' },
  pressed: { opacity: 0.7 },
  day: { minHeight: 24 },
});
