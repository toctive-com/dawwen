// SPDX-License-Identifier: AGPL-3.0-only
// The list of Settings (F0.9, T0.9-01): settings search on top, then the sections in the order of the IA. On a phone it
// is the whole screen; on a wide window it stays at the start, with the chosen section marked beside it.
import { searchSettings, type SettingsSection } from '@dawwen/core';
import { announce, Icon, ListItem, SPACING, Text, TextField, useTheme } from '@dawwen/ui';
import { useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { keyOf } from '../shell/destinations';
import { searchEntriesOf, sectionIconOf } from './sections';

/** The count is said after typing pauses, not after every letter. */
const ANNOUNCE_AFTER_MS = 600;

export function SettingsList({
  chosen,
  isWide,
  onChoose,
}: {
  /** The id of the section open beside the list, on a wide window. */
  chosen: string | undefined;
  isWide: boolean;
  onChoose: (section: SettingsSection) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const entries = useMemo(() => searchEntriesOf(i18n), [i18n]);
  const hits = useMemo(() => searchSettings(entries, query), [entries, query]);
  const isSearching = query.trim() !== '';
  const result = hits.length
    ? t('settings.search_count', { count: hits.length })
    : t('settings.search_none', { query: query.trim() });

  // A browser reads the live line below; a phone is told.
  useEffect(() => {
    if (!isSearching) return undefined;
    const timer = setTimeout(() => {
      announce(result);
    }, ANNOUNCE_AFTER_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [isSearching, result]);

  return (
    <ScrollView
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      testID="settings-list"
    >
      <View style={styles.search}>
        <TextField
          label={t('settings.search')}
          value={query}
          onChangeText={setQuery}
          inputMode="search"
          returnKeyType="search"
          autoCapitalize="none"
          // Enter opens the first hit, so a keyboard reaches a section in one step.
          onSubmitEditing={() => {
            const [first] = hits;
            if (isSearching && first) onChoose(first.section);
          }}
          testID="settings-search"
        />
        <View {...(Platform.OS === 'web' && { 'aria-live': 'polite' as const })}>
          {isSearching && (
            <Text variant="caption" color="muted" testID="settings-search-result">
              {result}
            </Text>
          )}
        </View>
      </View>
      {hits.length > 0 && (
        <View role="list" aria-label={t('settings.sections')}>
          {hits.map(({ section }) => (
            <View role="listitem" key={section.id}>
              <ListItem
                title={t(keyOf(section.title_key))}
                subtitle={t(keyOf(section.summary_key))}
                leading={<Icon name={sectionIconOf(section)} color={colors.muted} />}
                {...(!isWide && { trailing: <Icon name="chevron-right" color={colors.muted} /> })}
                isSelected={isWide && section.id === chosen}
                onPress={() => {
                  onChoose(section);
                }}
                testID={`settings-row-${section.id}`}
              />
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: SPACING.xl },
  search: { gap: SPACING.xs, paddingHorizontal: SPACING.lg, paddingBottom: SPACING.md },
});
