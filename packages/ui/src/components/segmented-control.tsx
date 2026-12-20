// SPDX-License-Identifier: AGPL-3.0-only
import { Pressable, StyleSheet, View } from 'react-native';
import { arrowKeys, tabStop } from '../arrow-keys.js';
import { useDirection } from '../direction.js';
import { useAccent, useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { Text } from './text.js';

export interface SegmentedControlProps<Value extends string> {
  /** The question that the choices answer. Nobody sees it, but screen readers say it. */
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
  testID?: string;
}

/** One of two to four short choices, such as "Day" and "Week". For parts of a page, use `Tabs`. */
export function SegmentedControl<Value extends string>({
  label,
  options,
  value,
  onChange,
  testID,
}: SegmentedControlProps<Value>) {
  const { colors } = useTheme();
  const { accent, onAccent } = useAccent();
  const direction = useDirection();
  return (
    <View
      role="radiogroup"
      aria-label={label}
      testID={testID}
      {...arrowKeys('radio', { direction, selects: true })}
      style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.control }]}
    >
      {options.map((option) => {
        const isSelected = option.value === value;
        return (
          <Pressable
            key={option.value}
            role="radio"
            aria-label={option.label}
            aria-checked={isSelected}
            {...tabStop(isSelected)}
            onPress={() => {
              if (!isSelected) onChange(option.value);
            }}
            style={({ pressed }) => [
              styles.option,
              isSelected && { backgroundColor: accent },
              pressed && styles.pressed,
            ]}
          >
            <Text
              variant="label"
              style={[styles.label, { color: isSelected ? onAccent : colors.text }]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { flexDirection: 'row', padding: 2, borderWidth: 1, borderRadius: RADII.md },
  option: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
  },
  label: { textAlign: 'center' },
  pressed: { opacity: 0.6 },
});
