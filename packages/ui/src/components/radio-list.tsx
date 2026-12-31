// SPDX-License-Identifier: AGPL-3.0-only
// One of a list of rows, such as the workspace of the switcher (F4.1). Imported from `@dawwen/ui/radio-list` and not from
// the index, so the screens that open it later load it with them, and the first route of the web build does not.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { arrowKeys, tabStop } from '../arrow-keys.js';
import { useDirection } from '../direction.js';
import { FOCUS_INSIDE } from '../focus.js';
import { Icon } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { SPACING } from '../tokens.js';
import { Text } from './text.js';

export interface RadioRow {
  key: string;
  /** What screen readers say. A text of the user (`isContent`) starts where its own language starts. */
  title: string;
  isContent?: boolean;
  /** Below the title, for example the name in the other language. */
  subtitle?: string | undefined;
  /** Before the texts, for example a `WorkspaceBadge`. Screen readers skip it. */
  leading?: ReactNode;
  /** A short text after them, such as the keys of a shortcut. */
  note?: string | undefined;
  /** What screen readers say after the title, such as the same shortcut in words. */
  hint?: string | undefined;
  testID?: string;
}

export interface RadioListProps {
  /** The name of the group, for screen readers. */
  label: string;
  rows: readonly RadioRow[];
  /** The key of the chosen row; none of them when it is not in the list. */
  chosen: string | undefined;
  onChoose: (key: string) => void;
}

/**
 * Rows of which one is chosen, with a check mark. Up and down move between them in a browser, and Enter or the space bar
 * chooses: choosing does more than mark, for example it closes the switcher. Tab stops at the chosen row, or at the first
 * one when the chosen is not shown.
 */
export function RadioList({ label, rows, chosen, onChoose }: RadioListProps) {
  const { colors } = useTheme();
  const direction = useDirection();
  const stop = rows.some((row) => row.key === chosen) ? chosen : rows[0]?.key;
  return (
    <View
      role="radiogroup"
      aria-label={label}
      {...arrowKeys('radio', { direction, selects: false, isVertical: true })}
    >
      {rows.map((row) => {
        const isChosen = row.key === chosen;
        return (
          <Pressable
            key={row.key}
            role="radio"
            aria-checked={isChosen}
            aria-label={row.title}
            {...(row.hint !== undefined && { accessibilityHint: row.hint })}
            {...tabStop(row.key === stop)}
            onPress={() => {
              onChoose(row.key);
            }}
            testID={row.testID}
            style={({ pressed }) => [
              styles.row,
              isChosen && { backgroundColor: colors.surface },
              pressed && styles.pressed,
            ]}
          >
            {row.leading}
            <View style={styles.texts}>
              <Text variant="label" isContent={row.isContent ?? false}>
                {row.title}
              </Text>
              {row.subtitle ? (
                <Text variant="caption" color="muted" isContent>
                  {row.subtitle}
                </Text>
              ) : null}
            </View>
            {row.note !== undefined && (
              <Text variant="caption" color="muted">
                {row.note}
              </Text>
            )}
            <View style={styles.mark}>
              {isChosen && <Icon name="check" size={18} color={colors.accent} />}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    ...FOCUS_INSIDE,
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  texts: { flex: 1, minWidth: 0 },
  mark: { width: 18 },
  pressed: { opacity: 0.6 },
});
