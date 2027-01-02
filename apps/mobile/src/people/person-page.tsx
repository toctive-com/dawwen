// SPDX-License-Identifier: AGPL-3.0-only
// The person page (E4 F4.4 Behavior 5, T4.4-05): who the person is, by which names, in which businesses, and what is
// open with them across all businesses. The sections come from `sections.tsx`, where later features add theirs.
import {
  Avatar,
  Badge,
  Button,
  Skeleton,
  SPACING,
  Text,
  useToast,
  useWindowClass,
  WorkspacePill,
} from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { DestinationScreen } from '../shell/screen';
import { lookOf, type WorkspaceSummary } from '../workspaces/workspace-list';
import { callUrl, openContact, whatsappUrl } from './contact';
import {
  type AliasRow,
  buildDirectory,
  type ItemRow,
  LINKABLE_WORKSPACES_QUERY,
  type LinkRow,
  PERSON_ALIASES_QUERY,
  PERSON_ITEMS_QUERY,
  PERSON_LINKS_QUERY,
  PERSON_QUERY,
  PERSON_WORKSPACES_QUERY,
  type PersonDetailRow,
  type PersonWorkspaceRow,
  sectionItems,
} from './directory';
import { RELATIONSHIP_LABELS } from './people-list';
import { personSections } from './sections';
// Registers the Facts section (T4.4-15) in its slot.
import './facts-section';

export function PersonPage({ personId }: { personId: string }) {
  // While the database of the user opens, nothing can be read yet.
  const client = useSyncClient();
  if (!client) {
    return (
      <DestinationScreen id="person" isBelowTab>
        <Loading />
      </DestinationScreen>
    );
  }
  return <Page personId={personId} />;
}

function Page({ personId }: { personId: string }) {
  const people = useQuery<PersonDetailRow>(PERSON_QUERY, [personId]);
  const links = useQuery<PersonWorkspaceRow>(PERSON_WORKSPACES_QUERY);
  const aliases = useQuery<AliasRow>(PERSON_ALIASES_QUERY);
  const workspaces = useQuery<WorkspaceSummary>(LINKABLE_WORKSPACES_QUERY);
  const itemLinks = useQuery<LinkRow>(PERSON_LINKS_QUERY, [personId]);
  const items = useQuery<ItemRow>(PERSON_ITEMS_QUERY, [personId]);
  const { hasSynced } = useSyncStatus();
  const [now] = useState(() => Date.now());

  const person = people.data.find((row) => row.id === personId);
  const entry = useMemo(
    () =>
      person &&
      buildDirectory({
        people: [person],
        links: links.data,
        aliases: aliases.data,
        waitingLinks: [],
        waitingItems: [],
        now,
      })[0],
    [person, links.data, aliases.data, now],
  );
  const sections = useMemo(
    () => sectionItems(itemLinks.data, items.data, personId),
    [itemLinks.data, items.data, personId],
  );

  if (people.isLoading || (!person && !hasSynced)) {
    return (
      <DestinationScreen id="person" isBelowTab>
        <Loading />
      </DestinationScreen>
    );
  }
  // A link to someone deleted, merged or not synced here: the registered "not here" state, with a way to all people.
  if (!person || !entry) return <DestinationScreen id="person" isBelowTab />;

  const workspaceNames = new Map(workspaces.data.map((w) => [w.id, w.name]));
  const roles = new Map(
    links.data.filter((l) => l.person_id === personId).map((l) => [l.workspace_id, l.role_title]),
  );
  const businesses = workspaces.data.filter((w) => entry.workspaceIds.includes(w.id));

  return (
    <DestinationScreen id="person" isBelowTab title={person.display_name}>
      <View style={styles.page} testID="person-page">
        <Header
          person={person}
          relationship={entry.relationship}
          aliases={entry.aliases}
          businesses={businesses}
          roles={roles}
        />
        {personSections().map(({ id, Component }) => (
          <Component key={id} person={person} items={sections} workspaceNames={workspaceNames} />
        ))}
      </View>
    </DestinationScreen>
  );
}

function Header({
  person,
  relationship,
  aliases,
  businesses,
  roles,
}: {
  person: PersonDetailRow;
  relationship: keyof typeof RELATIONSHIP_LABELS;
  aliases: readonly string[];
  businesses: readonly WorkspaceSummary[];
  roles: ReadonlyMap<string, string | null>;
}) {
  const { t } = useI18n();
  const isWide = useWindowClass() !== 'compact';
  return (
    <View style={[styles.header, isWide && styles.headerWide]} testID="person-header">
      <View style={styles.identity}>
        <Avatar name={person.display_name} size={64} />
        <View style={styles.names}>
          {person.name_alt !== null && (
            <Text isContent testID="person-name-alt">
              {person.name_alt}
            </Text>
          )}
          <View style={styles.badges}>
            <Badge label={t(RELATIONSHIP_LABELS[relationship])} />
          </View>
        </View>
      </View>
      <View style={styles.actions}>
        <ContactButtons person={person} />
        <Button
          kind="secondary"
          label={t('people.edit')}
          onPress={() => {
            router.push(`/people/${person.id}/edit`);
          }}
          testID="person-edit"
        />
        <Button
          kind="secondary"
          label={t('people.names')}
          onPress={() => {
            router.push(`/people/${person.id}/names`);
          }}
          testID="person-names"
        />
        <Button
          kind="secondary"
          icon="merge"
          label={t('people.merge')}
          onPress={() => {
            router.push(`/people/${person.id}/merge`);
          }}
          testID="person-merge"
        />
      </View>
      {businesses.length > 0 && (
        <View style={styles.block} testID="person-businesses">
          <Text variant="label" color="muted">
            {t('people.businesses')}
          </Text>
          <View role="list" style={styles.pills}>
            {businesses.map((workspace) => {
              const role = roles.get(workspace.id);
              return (
                <View key={workspace.id} role="listitem" style={styles.business}>
                  <WorkspacePill workspace={{ name: workspace.name, ...lookOf(workspace) }} />
                  {role ? (
                    <Text variant="caption" color="muted" isContent>
                      {role}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>
      )}
      {aliases.length > 0 && (
        <View style={styles.block} testID="person-aliases">
          <Text variant="label" color="muted">
            {t('people.aliases')}
          </Text>
          <View role="list" style={styles.pills}>
            {aliases.map((alias) => (
              <View key={alias} role="listitem">
                <Text isContent>{alias}</Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

/**
 * Call and WhatsApp through the phone's own apps (F4.4 Behavior 5): `tel:` and `https://wa.me/`, nothing sent by Dawwen.
 * Without a number there are no buttons; when no app opens the link, a message says so.
 */
function ContactButtons({ person }: { person: PersonDetailRow }) {
  const { t } = useI18n();
  const toast = useToast();
  const call = callUrl(person);
  const whatsapp = whatsappUrl(person);
  const open = (
    url: string,
    unavailable: 'people.call_unavailable' | 'people.whatsapp_unavailable',
  ) => {
    void openContact(url).then((isOpen) => {
      if (!isOpen) toast.show({ message: t(unavailable), tone: 'danger' });
    });
  };
  return (
    <>
      {call !== null && (
        <Button
          icon="phone"
          label={t('people.call')}
          onPress={() => {
            open(call, 'people.call_unavailable');
          }}
          testID="person-call"
        />
      )}
      {whatsapp !== null && (
        <Button
          kind="secondary"
          icon="message-circle"
          label={t('people.whatsapp')}
          onPress={() => {
            open(whatsapp, 'people.whatsapp_unavailable');
          }}
          testID="person-whatsapp"
        />
      )}
    </>
  );
}

function Loading() {
  const { t } = useI18n();
  return (
    <View aria-busy aria-label={t('people.loading')} role="progressbar" testID="person-loading">
      <View style={styles.identity}>
        <Skeleton width={64} height={64} radius="full" />
        <Skeleton width="50%" />
      </View>
      <Skeleton width="80%" />
      <Skeleton width="70%" />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignSelf: 'stretch', gap: SPACING.xl },
  header: { gap: SPACING.md },
  headerWide: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' },
  identity: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, flexGrow: 1 },
  names: { gap: SPACING.xs, flexShrink: 1 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  block: { gap: SPACING.xs, flexBasis: '100%' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, alignItems: 'center' },
  business: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
