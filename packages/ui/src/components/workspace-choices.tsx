// SPDX-License-Identifier: AGPL-3.0-only
// The chips of the agent's question "which business?" (E4 F4.1 Behavior 5, T4.1-09): when a spoken name fits several
// businesses as well, `workspaces.switch` returns them as choices and the chat shows them here. A tap answers the
// question. An archived business says so, so the owner knows that choosing it is the offer to bring it back.
import type { WorkspaceChip, WorkspaceColor, WorkspaceIcon } from '@dawwen/core';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { textOn, WORKSPACE_COLORS } from '../workspace-colors.js';
import { Text } from './text.js';

/** One business of the question: a chip of `workspaceSwitchUiSchema` (`@dawwen/core`), as the tool result gives it. */
export type WorkspaceChoice = WorkspaceChip;

/** A business with no colour or icon of its own, or one this version does not know, still gets a valid look. */
export const choiceLookOf = ({
  kind,
  color,
  icon,
}: Pick<WorkspaceChip, 'kind' | 'color' | 'icon'>): {
  color: WorkspaceColor;
  icon: WorkspaceIcon;
} => ({
  color: color ?? 'slate',
  icon: icon ?? (kind === 'personal' ? 'user' : 'briefcase'),
});

export interface WorkspaceChoicesProps {
  /** The question, which screen readers say as the name of the group: "أنهي واحدة؟". */
  label: string;
  choices: readonly WorkspaceChoice[];
  /** With the `workspace_id` of the chip. */
  onChoose: (workspaceId: string) => void;
  /** Next to an archived business: "مؤرشف" / "Archived". */
  archivedLabel: string;
  /** After an answer, or offline: shown, not pressable. */
  isDisabled?: boolean;
  testID?: string;
}

/** One chip per business, with its icon on its colour and its name: the colour is never the only sign (WCAG 1.4.1). */
export function WorkspaceChoices({
  label,
  choices,
  onChoose,
  archivedLabel,
  isDisabled = false,
  testID,
}: WorkspaceChoicesProps) {
  const { colors, name: theme } = useTheme();
  return (
    <View role="group" aria-label={label} testID={testID} style={styles.row}>
      {choices.map((choice) => {
        const look = choiceLookOf(choice);
        const fill = WORKSPACE_COLORS[theme][look.color];
        const name = choice.archived ? `${choice.name} · ${archivedLabel}` : choice.name;
        return (
          <Pressable
            key={choice.workspace_id}
            role="button"
            aria-label={name}
            aria-disabled={isDisabled}
            disabled={isDisabled}
            onPress={() => {
              onChoose(choice.workspace_id);
            }}
            testID={testID && `${testID}-${choice.workspace_id}`}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: colors.surface, borderColor: colors.control },
              // The colour of the business at the start, which flips in Arabic (F4.1 Behavior 7).
              { borderStartColor: fill },
              isDisabled && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            <View
              aria-hidden
              importantForAccessibility="no-hide-descendants"
              style={[styles.badge, { backgroundColor: fill }]}
            >
              <Icon name={look.icon} size={14} color={textOn(fill)} />
            </View>
            <Text variant="label" isContent style={styles.name}>
              {choice.name}
            </Text>
            {choice.archived && (
              <Text variant="caption" style={{ color: colors.muted }}>
                {archivedLabel}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  chip: {
    minHeight: 48,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderStartWidth: 4,
    borderRadius: RADII.full,
  },
  badge: {
    width: 24,
    height: 24,
    borderRadius: RADII.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { flexShrink: 1 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.6 },
});
