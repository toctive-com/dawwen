// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { arrowKeys, tabStop } from '../arrow-keys.js';
import { useDirection } from '../direction.js';
import { Icon } from '../icons/icon.js';
import { useAccent, useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';

export interface ChoiceCard<Value extends string> {
  value: Value;
  /** What screen readers say for the card: its content in words, such as "Phone number: +201012345678". */
  label: string;
  /** What the card shows. Screen readers say `label` instead. */
  children: ReactNode;
  testID?: string;
}

export interface ChoiceCardsProps<Value extends string> {
  /** The question that the cards answer, for screen readers. */
  label: string;
  cards: readonly ChoiceCard<Value>[];
  /** The chosen card; none of them when it is not in the list. */
  value: Value | undefined;
  onChange: (value: Value) => void;
  testID?: string;
}

/**
 * One of a few cards side by side, each with more than a short word, such as the two values of a field when two people
 * are merged. The chosen card has the accent edge and a check, so the colour is never the only signal. The cards share
 * the width equally and follow the direction of the screen; Tab stops at the chosen card, and the arrows move between
 * the cards and choose, as in `SegmentedControl`.
 */
export function ChoiceCards<Value extends string>({
  label,
  cards,
  value,
  onChange,
  testID,
}: ChoiceCardsProps<Value>) {
  const { colors } = useTheme();
  const { accent } = useAccent();
  const direction = useDirection();
  const stop = cards.some((card) => card.value === value) ? value : cards[0]?.value;
  return (
    <View
      role="radiogroup"
      aria-label={label}
      testID={testID}
      {...arrowKeys('radio', { direction, selects: true })}
      style={styles.group}
    >
      {cards.map((card) => {
        const isChosen = card.value === value;
        return (
          <Pressable
            key={card.value}
            role="radio"
            aria-label={card.label}
            aria-checked={isChosen}
            {...tabStop(card.value === stop)}
            onPress={() => {
              if (!isChosen) onChange(card.value);
            }}
            testID={card.testID}
            style={({ pressed }) => [
              styles.card,
              {
                borderColor: isChosen ? accent : colors.control,
                backgroundColor: colors.surface,
              },
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.content}>{card.children}</View>
            {isChosen && (
              <View style={styles.mark}>
                <Icon name="check" size={16} color={accent} />
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The end side of a card: the check (16) and a little air around it. */
const MARK_SPACE = 16 + SPACING.xs * 2;

const styles = StyleSheet.create({
  group: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'stretch' },
  card: {
    flex: 1,
    flexBasis: 0,
    minHeight: 48,
    // Narrow at the sides, with the check in the corner of the end side: two cards share a phone's width, and a
    // number such as +201012345678 stays on one line in both languages.
    paddingVertical: SPACING.md,
    paddingStart: SPACING.sm,
    paddingEnd: MARK_SPACE,
    borderWidth: 2,
    borderRadius: RADII.md,
  },
  content: { flex: 1, gap: SPACING.xs, justifyContent: 'center' },
  mark: { position: 'absolute', top: SPACING.xs, end: SPACING.xs },
  pressed: { opacity: 0.6 },
});
