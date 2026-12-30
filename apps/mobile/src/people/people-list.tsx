// SPDX-License-Identifier: AGPL-3.0-only
// الناس (E4 F4.4, T4.4-05): the directory across all businesses. A search finds a person by any name they are called,
// written in Arabic, Latin letters or Franco ("حسن", "Hassan", "7assan", "الواد حسن"); filters keep a relationship, a
// business, or the people something waits on (`?filter=waiting`). Everything is read on the device, so it works offline.
import type { MessageKey } from '@dawwen/i18n';
import {
  Avatar,
  Badge,
  Button,
  Chip,
  EmptyState,
  HorizontalList,
  ListItem,
  Skeleton,
  SPACING,
  Text,
  TextField,
} from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { DestinationEmptyState, DestinationScreen } from '../shell/screen';
import type { WorkspaceSummary } from '../workspaces/workspace-list';
import {
  type AliasRow,
  buildDirectory,
  type DirectoryEntry,
  type DirectoryFilter,
  filterDirectory,
  isFiltered,
  LINKABLE_WORKSPACES_QUERY,
  type LinkRow,
  PEOPLE_QUERY,
  PERSON_ALIASES_QUERY,
  PERSON_WORKSPACES_QUERY,
  type PersonRow,
  type PersonWorkspaceRow,
  type Relationship,
  RELATIONSHIPS,
  WAITING_ITEMS_QUERY,
  WAITING_LINKS_QUERY,
} from './directory';

export const RELATIONSHIP_LABELS: Readonly<Record<Relationship, MessageKey>> = {
  staff: 'people.relationship_staff',
  client: 'people.relationship_client',
  supplier: 'people.relationship_supplier',
  partner: 'people.relationship_partner',
  family: 'people.relationship_family',
  other: 'people.relationship_other',
};

export function PeopleList() {
  // While the database of the user opens, nothing can be read yet.
  const client = useSyncClient();
  return (
    <DestinationScreen id="people" isBelowTab>
      {client ? <Directory /> : <Loading />}
    </DestinationScreen>
  );
}

function Directory() {
  const { t, locale } = useI18n();
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  const isWaiting = filter === 'waiting';
  const people = useQuery<PersonRow>(PEOPLE_QUERY);
  const links = useQuery<PersonWorkspaceRow>(PERSON_WORKSPACES_QUERY);
  const aliases = useQuery<AliasRow>(PERSON_ALIASES_QUERY);
  const workspaces = useQuery<WorkspaceSummary>(LINKABLE_WORKSPACES_QUERY);
  const waitingLinks = useQuery<LinkRow>(WAITING_LINKS_QUERY);
  const waitingItems = useQuery<{ id: string; status: string | null }>(WAITING_ITEMS_QUERY);
  const { hasSynced } = useSyncStatus();
  const [query, setQuery] = useState('');
  const [relationship, setRelationship] = useState<Relationship | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  // Aliases that expire stop matching; the list does not need to notice the second they do.
  const [now] = useState(() => Date.now());

  const entries = useMemo(
    () =>
      buildDirectory({
        people: people.data,
        links: links.data,
        aliases: aliases.data,
        waitingLinks: waitingLinks.data,
        waitingItems: waitingItems.data,
        now,
      }),
    [people.data, links.data, aliases.data, waitingLinks.data, waitingItems.data, now],
  );
  const personalWorkspaceId = workspaces.data.find((w) => w.kind === 'personal')?.id ?? null;
  const shownFilter: DirectoryFilter = {
    query,
    relationship,
    workspaceId,
    personalWorkspaceId,
    isWaiting,
  };
  const shown = filterDirectory(entries, shownFilter, locale);
  const workspaceNames = new Map(workspaces.data.map((w) => [w.id, w.name]));

  // What the device has shows at once, also offline. Nothing before the first complete sync is not an empty list yet.
  if (people.isLoading || (people.data.length === 0 && !hasSynced)) return <Loading />;
  // F4.4 AC 9: with nobody in the directory, the registered empty state and its "add a person".
  if (people.data.length === 0) return <DestinationEmptyState id="people" />;

  const setWaiting = (on: boolean) => {
    router.setParams({ filter: on ? 'waiting' : undefined });
  };
  const clear = () => {
    setQuery('');
    setRelationship(null);
    setWorkspaceId(null);
    setWaiting(false);
  };

  return (
    <View style={styles.directory} testID="people">
      <View style={styles.top}>
        <TextField
          label={t('people.search')}
          hint={t('people.search_hint')}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          returnKeyType="search"
          testID="people-search"
        />
        <Button
          kind="secondary"
          icon="plus"
          label={t('shell.add_person')}
          onPress={() => {
            router.push('/people/new');
          }}
          testID="people-add"
        />
      </View>
      <View style={styles.filters} role="group" aria-label={t('people.filters')}>
        <HorizontalList>
          <Chip
            label={t('people.filter_waiting')}
            icon="hourglass"
            isSelected={isWaiting}
            onPress={() => {
              setWaiting(!isWaiting);
            }}
            testID="filter-waiting"
          />
        </HorizontalList>
        <FilterGroup label={t('people.filter_relationship')} testID="filter-relationship">
          {RELATIONSHIPS.map((value) => (
            <Chip
              key={value}
              label={t(RELATIONSHIP_LABELS[value])}
              isSelected={relationship === value}
              onPress={() => {
                setRelationship(relationship === value ? null : value);
              }}
              testID={`filter-relationship-${value}`}
            />
          ))}
        </FilterGroup>
        {workspaces.data.length > 1 && (
          <FilterGroup label={t('people.filter_business')} testID="filter-business">
            {workspaces.data.map((workspace) => (
              <Chip
                key={workspace.id}
                label={workspace.name}
                isContent
                isSelected={workspaceId === workspace.id}
                onPress={() => {
                  setWorkspaceId(workspaceId === workspace.id ? null : workspace.id);
                }}
                testID={`filter-business-${workspace.id}`}
              />
            ))}
          </FilterGroup>
        )}
      </View>
      {/* Says how many match after each letter, for screen readers too. */}
      <View aria-live="polite" accessibilityLiveRegion="polite">
        <Text variant="caption" color="muted" testID="people-count">
          {t('people.count', { count: shown.length })}
        </Text>
      </View>
      {shown.length === 0 ? (
        <View testID="people-no-match">
          <EmptyState
            icon="search"
            title={t('people.no_match')}
            {...(isFiltered(shownFilter) && {
              action: { label: t('people.clear_filters'), onPress: clear },
            })}
          />
        </View>
      ) : (
        <View role="list" testID="people-list">
          {shown.map((entry) => (
            <View key={entry.id} role="listitem">
              <PersonRowItem entry={entry} workspaceNames={workspaceNames} />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function PersonRowItem({
  entry,
  workspaceNames,
}: {
  entry: DirectoryEntry;
  workspaceNames: ReadonlyMap<string, string>;
}) {
  const { t } = useI18n();
  const businesses = entry.workspaceIds
    .map((id) => workspaceNames.get(id))
    .filter((name): name is string => name !== undefined);
  return (
    <ListItem
      title={entry.name}
      subtitle={[t(RELATIONSHIP_LABELS[entry.relationship]), ...businesses].join(' · ')}
      leading={<Avatar name={entry.name} />}
      {...(entry.waiting > 0 && {
        trailing: (
          <Badge
            tone="warning"
            icon="hourglass"
            label={t('people.waiting_count', { count: entry.waiting })}
          />
        ),
      })}
      onPress={() => {
        router.push(`/people/${entry.id}`);
      }}
      testID={`person-${entry.id}`}
    />
  );
}

/** A row of chips with its name for screen readers, which say the group before its first chip. */
function FilterGroup({
  label,
  testID,
  children,
}: {
  label: string;
  testID: string;
  children: ReactNode;
}) {
  return (
    <View role="group" aria-label={label} testID={testID}>
      <HorizontalList>{children}</HorizontalList>
    </View>
  );
}

const SKELETON_ROWS = 4;

function Loading() {
  const { t } = useI18n();
  return (
    <View aria-busy aria-label={t('people.loading')} role="progressbar" testID="people-loading">
      {Array.from({ length: SKELETON_ROWS }, (_, n) => (
        <View key={n} style={styles.skeletonRow}>
          <Skeleton width={40} height={40} radius="full" />
          <Skeleton width="60%" />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  directory: { alignSelf: 'stretch', gap: SPACING.md },
  top: { gap: SPACING.md },
  filters: { gap: SPACING.xs, marginHorizontal: -SPACING.lg },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 56,
    paddingHorizontal: SPACING.lg,
  },
});
