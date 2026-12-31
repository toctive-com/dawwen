// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Icon, type IconName } from '../icons/icon.js';
import { useAccent, useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { Text } from './text.js';

interface Common {
  label: string;
  icon?: IconName;
  /** Before the label instead of `icon`, such as the coloured icon of a status. */
  leading?: ReactNode;
  /** The label is a text of the user, such as a tag. */
  isContent?: boolean;
  /** What screen readers say instead of the label, when the label alone does not say what it is: "Status: To do". */
  readerLabel?: string;
  /** 32 high, for the chips of a row; the target around it stays 48. */
  isSmall?: boolean;
  testID?: string;
}

export type ChipProps = Common &
  (
    | {
        /** A choice that is on or off, such as a filter. */
        isSelected: boolean;
        onPress: () => void;
      }
    | {
        /** Something that can be taken away, such as a tag. */
        onRemove: () => void;
        /** What screen readers say for ✕, with the name in it. */
        removeLabel: string;
      }
    | {
        /** A value that opens a menu of its choices, such as the status of a task: whether the menu is open. */
        opens: boolean;
        onPress: () => void;
      }
    /** Only shows a value, such as a project that is chosen elsewhere. */
    | { isStatic: true }
  );

export function Chip(props: ChipProps) {
  const { label, icon, leading, isContent = false, readerLabel, isSmall = false, testID } = props;
  const { colors } = useTheme();
  const { accent, onAccent } = useAccent();
  const isSelected = 'isSelected' in props && props.isSelected;
  const text = isSelected ? onAccent : colors.text;
  const look = [
    styles.chip,
    isSmall && styles.small,
    isSelected
      ? { backgroundColor: accent, borderColor: accent }
      : { backgroundColor: colors.surface, borderColor: colors.control },
  ];
  const shownIcon = isSelected ? 'check' : icon;
  const content = (
    <>
      {isSelected || !leading
        ? shownIcon && <Icon name={shownIcon} size={16} color={text} />
        : leading}
      <Text
        variant={isSmall ? 'caption' : 'label'}
        isContent={isContent}
        {...(isSmall && { numberOfLines: 1 })}
        style={[styles.label, { color: text }]}
      >
        {label}
      </Text>
      {'opens' in props && !isSmall && <Icon name="chevron-down" size={16} color={text} />}
    </>
  );
  if ('onRemove' in props) {
    return (
      <View testID={testID} style={look}>
        {content}
        <Pressable
          role="button"
          aria-label={props.removeLabel}
          onPress={props.onRemove}
          style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
        >
          <Icon name="x" size={16} />
        </Pressable>
      </View>
    );
  }
  if ('isStatic' in props) {
    return (
      <View accessible aria-label={readerLabel ?? label} testID={testID} style={look}>
        {content}
      </View>
    );
  }
  if ('opens' in props) {
    return (
      <Pressable
        role="button"
        aria-label={readerLabel ?? label}
        aria-expanded={props.opens}
        {...(Platform.OS === 'web' && { 'aria-haspopup': 'menu' })}
        onPress={props.onPress}
        // A small chip is 32 high: 8 around it make a target for a finger.
        {...(isSmall && { hitSlop: SPACING.sm })}
        testID={testID}
        style={({ pressed }) => [look, pressed && styles.pressed]}
      >
        {content}
      </Pressable>
    );
  }
  return (
    <Pressable
      role="checkbox"
      aria-label={readerLabel ?? label}
      aria-checked={isSelected}
      onPress={props.onPress}
      testID={testID}
      style={({ pressed }) => [look, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderRadius: RADII.full,
  },
  small: { minHeight: 32, maxWidth: 200, paddingHorizontal: SPACING.sm },
  label: { flexShrink: 1 },
  // As large as a finger, and its end is the end of the chip.
  remove: {
    width: 48,
    minHeight: 48,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    marginEnd: -SPACING.md,
    marginVertical: -1, // over the edge of the chip
  },
  pressed: { opacity: 0.6 },
});
