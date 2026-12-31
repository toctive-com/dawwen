// SPDX-License-Identifier: AGPL-3.0-only
// What the switcher of the header shows (F4.1 Behavior 5): "All businesses" pinned first, then the live workspaces in
// the order of the user, with a search field when there are more than seven. A sheet on a phone and a popover on web
// and desktop hold it (scope-switcher.tsx), which load this file only when it first opens.
import { type ActiveScope, normalizeArabic } from '@dawwen/core';
import {
  Icon,
  ListItem,
  SPACING,
  Text,
  TextField,
  useTheme,
  WORKSPACE_BADGE_SIZE,
  WorkspaceBadge,
} from '@dawwen/ui';
import { RadioList, type RadioRow } from '@dawwen/ui/radio-list';
import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { lookOf, type WorkspaceSummary } from './workspace-list';

/** The switcher has a search field from this many workspaces on (F4.1: "search field when > 7 workspaces"). */
export const SEARCH_FROM = 8;

/** A workspace of the switcher: the list's columns and the name in the other language, which search also finds. */
export interface SwitcherRow extends WorkspaceSummary {
  name_alt: string | null;
}

/**
 * The workspaces whose name or other name holds the query, both folded with `normalizeArabic` (the one Arabic fold of
 * the plan): «المطعّم», «المطعم» and «مطعم» find the same row, and so does «zayed» for «Zayed Kitchen».
 */
export function filterWorkspaces<Row extends Pick<SwitcherRow, 'name' | 'name_alt'>>(
  rows: readonly Row[],
  query: string,
): Row[] {
  const folded = normalizeArabic(query);
  if (!folded) return [...rows];
  return rows.filter((row) =>
    [row.name, row.name_alt].some((name) => name && normalizeArabic(name).includes(folded)),
  );
}

export interface SwitcherPanelProps {
  rows: readonly SwitcherRow[];
  scope: ActiveScope;
  onChoose: (scope: ActiveScope) => void;
  onManage: () => void;
  /**
   * The shortcut of a place, such as «Ctrl+1», on web and desktop once the keys have loaded: 0 is "All businesses",
   * 1…9 the workspaces in their order. It comes from switch-keys.ts through the header, so the two parts that load later
   * share no code, which would otherwise go to the first route.
   */
  keysOf?: ((place: number) => string | undefined) | undefined;
  /** A sheet scrolls already; a popover scrolls the list and keeps the field and the link in place. */
  isInSheet: boolean;
}

/** The key of "All businesses" in the list; a workspace has its id, which is a UUID. */
const PORTFOLIO = 'portfolio';

export default function SwitcherPanel({
  rows,
  scope,
  onChoose,
  onManage,
  keysOf,
  isInSheet,
}: SwitcherPanelProps) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const hasSearch = rows.length >= SEARCH_FROM;
  const shown = hasSearch ? filterWorkspaces(rows, query) : rows;
  // The place of a workspace is its place in the whole list, whatever search hides.
  const shortcutOf = (place: number) => {
    const keys = keysOf?.(place);
    return keys === undefined ? {} : { note: keys, hint: t('switcher.shortcut', { keys }) };
  };
  const choices: RadioRow[] = [
    {
      key: PORTFOLIO,
      title: t('shell.portfolio'),
      leading: <PortfolioBadge />,
      ...shortcutOf(0),
      testID: 'switcher-portfolio',
    },
    ...shown.map((row): RadioRow => ({
      key: row.id,
      title: row.name,
      isContent: true,
      subtitle: row.name_alt ?? undefined,
      leading: <WorkspaceBadge {...lookOf(row)} />,
      ...shortcutOf(rows.indexOf(row) + 1),
      testID: `switcher-${row.id}`,
    })),
  ];
  const list = (
    <>
      <RadioList
        label={t('switcher.title')}
        rows={choices}
        chosen={scope.kind === 'portfolio' ? PORTFOLIO : scope.id}
        onChoose={(key) => {
          onChoose(key === PORTFOLIO ? { kind: 'portfolio' } : { kind: 'workspace', id: key });
        }}
      />
      <View aria-live="polite" style={styles.noMatch}>
        {hasSearch && shown.length === 0 && (
          <Text color="muted">{t('switcher.no_match', { query: query.trim() })}</Text>
        )}
      </View>
    </>
  );
  return (
    <View style={styles.panel} testID="switcher">
      {hasSearch && (
        <View style={styles.search}>
          <TextField
            label={t('switcher.search')}
            value={query}
            onChangeText={setQuery}
            autoFocus={Platform.OS === 'web'}
            returnKeyType="search"
            testID="switcher-search"
          />
        </View>
      )}
      {isInSheet ? (
        list
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll}>
          {list}
        </ScrollView>
      )}
      <ListItem
        title={t('switcher.manage')}
        leading={<Icon name="settings" color={colors.muted} />}
        onPress={onManage}
        testID="switcher-manage"
      />
    </View>
  );
}

/** "All businesses" has the grid where a workspace has its badge. */
function PortfolioBadge() {
  const { colors } = useTheme();
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.portfolio, { borderColor: colors.border }]}
    >
      <Icon name="layout-grid" size={18} color={colors.muted} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flexShrink: 1 },
  search: { padding: SPACING.md, paddingBottom: SPACING.xs },
  scroll: { flexGrow: 0, flexShrink: 1 },
  portfolio: {
    width: WORKSPACE_BADGE_SIZE,
    height: WORKSPACE_BADGE_SIZE,
    borderRadius: WORKSPACE_BADGE_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noMatch: { paddingHorizontal: SPACING.lg },
});
