// SPDX-License-Identifier: AGPL-3.0-only
// The way to the tag manager (T4.2-09) on the Workspaces tab, below the list of workspaces and not in it: tags are
// tenant-wide or of one workspace, so their manager is one page for all.
import { Icon, ListItem, SPACING, useTheme } from '@dawwen/ui';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';

export function TagsEntry() {
  const { t } = useI18n();
  const { colors } = useTheme();
  return (
    <View style={styles.entry}>
      <ListItem
        title={t('shell.tags')}
        leading={<Icon name="tag" color={colors.muted} />}
        trailing={<Icon name="chevron-right" color={colors.muted} />}
        onPress={() => {
          router.push('/w/tags');
        }}
        testID="workspaces-tags"
      />
    </View>
  );
}

const styles = StyleSheet.create({ entry: { marginTop: SPACING.xl } });
