// SPDX-License-Identifier: AGPL-3.0-only
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, type IconName } from '../icons/icon.js';
import { useAccent, useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { Text } from './text.js';

interface Common {
  label: string;
  icon?: IconName;
  /** The label is a text of the user, such as a tag. */
  isContent?: boolean;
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
  );

export function Chip(props: ChipProps) {
  const { label, icon, isContent = false, testID } = props;
  const { colors } = useTheme();
  const { accent, onAccent } = useAccent();
  const isSelected = 'isSelected' in props && props.isSelected;
  const text = isSelected ? onAccent : colors.text;
  const look = [
    styles.chip,
    isSelected
      ? { backgroundColor: accent, borderColor: accent }
      : { backgroundColor: colors.surface, borderColor: colors.control },
  ];
  const shownIcon = isSelected ? 'check' : icon;
  const content = (
    <>
      {shownIcon && <Icon name={shownIcon} size={16} color={text} />}
      <Text variant="label" isContent={isContent} style={[styles.label, { color: text }]}>
        {label}
      </Text>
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
  return (
    <Pressable
      role="checkbox"
      aria-label={label}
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
