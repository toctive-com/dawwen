// SPDX-License-Identifier: AGPL-3.0-only
// The state of a capture on its way (F1.2 "States shown to the user", T0.2-09). Which state a capture is in, from
// `local_uploads` and the synced columns, and its words in ar/en, belong to the Processing list (T1.2-08).
import { StyleSheet, View } from 'react-native';
import type { IconName } from '../icons/icon.js';
import { Icon } from '../icons/icon.js';
import { useAccent, useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { Text } from './text.js';

/**
 * `local`: saved on the device. `uploading`: on its way. `processing`: the server understands it. `filed`, `needs_review`
 * and `failed`: where processing ended (or the upload, for `failed`).
 */
export const CAPTURE_STATUSES = [
  'local',
  'uploading',
  'processing',
  'filed',
  'needs_review',
  'failed',
] as const;

export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];

type Tone = 'muted' | 'accent' | 'success' | 'warning' | 'danger';

export const CAPTURE_STATUS_LOOK: Record<CaptureStatus, { icon: IconName; tone: Tone }> = {
  local: { icon: 'smartphone', tone: 'muted' },
  uploading: { icon: 'cloud-upload', tone: 'accent' },
  processing: { icon: 'hourglass', tone: 'accent' },
  filed: { icon: 'circle-check', tone: 'success' },
  needs_review: { icon: 'circle-alert', tone: 'warning' },
  failed: { icon: 'triangle-alert', tone: 'danger' },
};

export interface CaptureStatusBadgeProps {
  status: CaptureStatus;
  /** The state in words, such as "بيترفع 40%". The colour and the icon alone say nothing. */
  label: string;
  testID?: string;
}

/** Only shows the state. The icon has its colour; the words keep the colour of text, so they read on every theme. */
export function CaptureStatusBadge({ status, label, testID }: CaptureStatusBadgeProps) {
  const { colors } = useTheme();
  const { accent } = useAccent();
  const { icon, tone } = CAPTURE_STATUS_LOOK[status];
  const iconColor = {
    muted: colors.muted,
    accent,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
  }[tone];
  return (
    <View
      accessible
      aria-label={label}
      testID={testID}
      style={[styles.badge, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Icon name={icon} size={16} color={iconColor} />
      <Text variant="caption" style={styles.label}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: SPACING.xs,
    minHeight: 24,
    paddingHorizontal: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADII.full,
  },
  label: { flexShrink: 1 },
});
