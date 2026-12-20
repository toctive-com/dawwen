// SPDX-License-Identifier: AGPL-3.0-only
import { StyleSheet, View } from 'react-native';
import { Icon, type IconName } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { SPACING } from '../tokens.js';
import { Button, type ButtonProps } from './button.js';
import { Text } from './text.js';

export interface EmptyStateProps {
  icon: IconName;
  title: string;
  /** Why it is empty, or what will be here. */
  message?: string;
  /** The next step. */
  action?: Pick<ButtonProps, 'label' | 'onPress' | 'icon'>;
}

export function EmptyState({ icon, title, message, action }: EmptyStateProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.box}>
      <Icon name={icon} size={48} color={colors.muted} />
      <Text variant="heading" isHeading style={styles.text}>
        {title}
      </Text>
      {message !== undefined && (
        <Text color="muted" style={styles.text}>
          {message}
        </Text>
      )}
      {action && <Button {...action} />}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: SPACING.md, padding: SPACING.xxl },
  text: { textAlign: 'center' },
});
