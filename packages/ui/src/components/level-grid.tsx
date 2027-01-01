// SPDX-License-Identifier: AGPL-3.0-only
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { Text } from './text.js';

/** How much of something a cell holds: its look, from filled to a dashed edge. The words say the same. */
export type LevelStrength = 'strong' | 'medium' | 'light' | 'none';

export interface LevelGridCell {
  key: string;
  /** What the cell is, such as an hour: "10:00 AM". */
  title: string;
  /** Its level in words, such as "High": never only a colour. */
  level: string;
  strength: LevelStrength;
  testID?: string;
}

export interface LevelGridProps {
  /** What the grid is. Nobody sees it, but screen readers say it. */
  label: string;
  cells: readonly LevelGridCell[];
  onPress: (index: number) => void;
  testID?: string;
}

/**
 * A level for each of a row of things, such as the energy of each hour of the day, where a press changes one. The cells
 * run in the reading direction and wrap, so the order is the same in both languages. A cell has no label of its own:
 * screen readers say its visible title and level, so the name always matches what is seen (WCAG 2.5.3).
 */
export function LevelGrid({ label, cells, onPress, testID }: LevelGridProps) {
  const { colors } = useTheme();
  const looks = {
    strong: {
      cell: { backgroundColor: colors.accent, borderColor: colors.accent },
      text: colors.onAccent,
    },
    medium: {
      cell: { backgroundColor: colors.surface, borderColor: colors.accent, borderWidth: 2 },
      text: colors.text,
    },
    light: {
      cell: { backgroundColor: colors.surface, borderColor: colors.control },
      text: colors.text,
    },
    none: {
      cell: {
        backgroundColor: colors.background,
        borderColor: colors.control,
        borderStyle: 'dashed' as const,
      },
      text: colors.muted,
    },
  } satisfies Record<LevelStrength, { cell: object; text: string }>;
  return (
    <View role="list" aria-label={label} testID={testID} style={styles.grid}>
      {cells.map((cell, index) => (
        <View role="listitem" key={cell.key} style={styles.slot}>
          <Pressable
            role="button"
            onPress={() => onPress(index)}
            testID={cell.testID}
            style={({ pressed }) => [
              styles.cell,
              looks[cell.strength].cell,
              pressed && styles.pressed,
            ]}
          >
            <Text variant="caption" style={{ color: looks[cell.strength].text }}>
              {cell.title}
            </Text>
            <Text variant="label" style={{ color: looks[cell.strength].text }}>
              {cell.level}
            </Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  // Four hours fit a row of a phone, six a wider window; each at least as large as a finger.
  slot: { width: 88 },
  cell: {
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: SPACING.xs,
    borderWidth: 1,
    borderRadius: RADII.sm,
  },
  pressed: { opacity: 0.6 },
});
