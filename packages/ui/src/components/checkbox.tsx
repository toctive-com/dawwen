// SPDX-License-Identifier: AGPL-3.0-only
import { Pressable, StyleSheet } from 'react-native';
import { Icon } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { SPACING } from '../tokens.js';

export interface CheckboxProps {
  /** What pressing does, with the name of the thing: "Complete “Call the supplier”". Screen readers say it. */
  label: string;
  isChecked: boolean;
  onPress: () => void;
  testID?: string;
}

/**
 * The round box before a task: ticked when it is done. Pressing it does the next thing, such as completing or reopening;
 * the colour alone says nothing, so the tick and the label carry it. 28 large, with a target of 48 around it.
 */
export function Checkbox({ label, isChecked, onPress, testID }: CheckboxProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      role="checkbox"
      aria-label={label}
      aria-checked={isChecked}
      onPress={onPress}
      hitSlop={SPACING.sm + 2}
      testID={testID}
      style={({ pressed }) => [styles.box, pressed && styles.pressed]}
    >
      <Icon
        name={isChecked ? 'circle-check' : 'circle'}
        size={28}
        color={isChecked ? colors.success : colors.muted}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', minWidth: 28, minHeight: 28 },
  pressed: { opacity: 0.6 },
});
