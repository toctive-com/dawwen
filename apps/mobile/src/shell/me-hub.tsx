// SPDX-License-Identifier: AGPL-3.0-only
// أنا (E4 F4.7 Behavior 1, D-063): the home of every destination without a tab. الناس is the first row, then the groups
// تخطيط, تأمل and النظام. Made from the route registry, so a group appears with its first registered row.
import { type MeGroup, meHubOf } from '@dawwen/core';
import type { MessageKey } from '@dawwen/i18n';
import { Icon, ListItem, SPACING, Text, useTheme } from '@dawwen/ui';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { destinations, iconOf, keyOf } from './destinations';

/** The People row stands alone above the groups. */
const GROUP_TITLES: Record<Exclude<MeGroup, 'people'>, MessageKey> = {
  plan: 'shell.group_plan',
  reflect: 'shell.group_reflect',
  system: 'shell.group_system',
};

export function MeHub() {
  const { t } = useI18n();
  const { colors } = useTheme();
  return (
    <View style={styles.hub} testID="me-hub">
      {meHubOf(destinations()).map(({ group, rows }) => (
        <View key={group} style={styles.group} testID={`me-${group}`}>
          {group !== 'people' && (
            <Text variant="label" color="muted" isHeading>
              {t(GROUP_TITLES[group])}
            </Text>
          )}
          <View role="list">
            {rows.map((destination) => (
              <View role="listitem" key={destination.id}>
                <ListItem
                  title={t(keyOf(destination.title_key))}
                  leading={<Icon name={iconOf(destination)} color={colors.muted} />}
                  trailing={<Icon name="chevron-right" color={colors.muted} />}
                  onPress={() => {
                    router.push(destination.route);
                  }}
                  testID={`me-row-${destination.id}`}
                />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  hub: { gap: SPACING.xl },
  group: { gap: SPACING.sm },
});
