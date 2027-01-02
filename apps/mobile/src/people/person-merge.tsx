// SPDX-License-Identifier: AGPL-3.0-only
// Merging two people (E4 F4.4 Behavior 6, T4.4-08), from the person page: the other person is picked from the
// directory, then the two stand side by side. The owner says who stays and, for each field where they differ, which
// value is kept, and sees what moves (linked items, names, facts, businesses) before the confirmation. The merge is one
// `people.merge` on this device, so it works offline; its toast undoes it in one press (F4.4-AC3). What is shown and
// sent is worked out in merge-model.ts.
import {
  type AnyCommand,
  linkPersonWorkspace,
  mergePeople,
  relinkPersonItem,
  removePersonItemLinks,
  unlinkPersonWorkspace,
  unmergePerson,
} from '@dawwen/core';
import type { MessageKey } from '@dawwen/i18n';
import {
  Avatar,
  Badge,
  Button,
  ChoiceCards,
  Dialog,
  ListItem,
  Skeleton,
  SPACING,
  Text,
  TextField,
} from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { router } from 'expo-router';
import { type ReactNode, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { DestinationScreen } from '../shell/screen';
import { type Client, recordedChanges, useUndoable } from '../shell/undoable';
import {
  type AliasRow,
  buildDirectory,
  filterDirectory,
  NO_FILTER,
  PEOPLE_QUERY,
  PERSON_ALIASES_QUERY,
  PERSON_WORKSPACES_QUERY,
  type LinkRow,
  type PersonDetailRow,
  type PersonRow,
  type PersonWorkspaceRow,
  relationshipOf,
} from './directory';
import {
  type FactRow,
  type FieldChoice,
  fieldChoicesOf,
  MERGE_FACTS_QUERY,
  MERGE_ITEM_LINKS_QUERY,
  MERGE_PEOPLE_QUERY,
  mergeArgsOf,
  type MergeField,
  mergePreviewOf,
  mergeUndoSteps,
  type UndoStep,
} from './merge-model';
import { RELATIONSHIP_LABELS } from './people-list';

const FIELD_LABELS: Readonly<Record<MergeField, MessageKey>> = {
  display_name: 'people.field_name',
  name_alt: 'people.field_name_alt',
  phone_e164: 'people.field_phone',
  email: 'people.field_email',
  wa_id: 'people.field_wa_id',
  relationship: 'people.field_relationship',
  notes: 'people.field_notes',
};

/** Fields whose value is written left to right whatever the language of the screen. */
const LTR_FIELDS: ReadonlySet<MergeField> = new Set(['phone_e164', 'email', 'wa_id']);

/** Keeps a number or an address in one direction inside an Arabic screen (Unicode isolates). */
const isolated = (text: string) => `\u2066${text}\u2069`;

/** The commands an undo of a merge runs (`mergeUndo` of core), by their names. */
const UNDO_COMMANDS: ReadonlyMap<string, AnyCommand> = new Map(
  [
    unmergePerson,
    relinkPersonItem,
    removePersonItemLinks,
    linkPersonWorkspace,
    unlinkPersonWorkspace,
  ].map((command) => [command.name, command as AnyCommand]),
);

/**
 * Runs the steps of an undo one after the other. The first refusal here stops the rest and is thrown. The server settles
 * each step on its own, later: when it refuses the unmerge, the steps after it change nothing there (`mergeUndo`).
 */
async function runSteps(client: Client, steps: readonly UndoStep[]): Promise<void> {
  for (const step of steps) {
    const command = UNDO_COMMANDS.get(step.name);
    if (!command) throw new Error(`No command ${step.name} for the undo of a merge`);
    await client.write(command, step.args);
  }
}

/**
 * The undo of a merge that went through, from what it recorded; none when the record cannot be read. The merge stands
 * either way, so a failed read must not say that it failed.
 */
async function stepsOf(client: Client, commandId: string): Promise<UndoStep[] | undefined> {
  try {
    const steps = mergeUndoSteps(await recordedChanges(client, commandId));
    return steps.length > 0 ? steps : undefined;
  } catch {
    return undefined;
  }
}

export function PersonMerge({ personId }: { personId: string }) {
  // While the database of the user opens, nothing can be read yet.
  const client = useSyncClient();
  if (!client) {
    return (
      <DestinationScreen id="person-merge" isBelowTab>
        <Loading />
      </DestinationScreen>
    );
  }
  return <Merge personId={personId} />;
}

function Merge({ personId }: { personId: string }) {
  const people = useQuery<PersonRow>(PEOPLE_QUERY);
  const { hasSynced } = useSyncStatus();
  const [otherId, setOtherId] = useState<string | null>(null);
  const person = people.data.find((row) => row.id === personId);

  if (people.isLoading || (!person && !hasSynced)) {
    return (
      <DestinationScreen id="person-merge" isBelowTab>
        <Loading />
      </DestinationScreen>
    );
  }
  // Deleted or merged meanwhile, here or on another device: the registered "not here" state.
  if (!person) return <DestinationScreen id="person-merge" isBelowTab />;
  const other = otherId === null ? undefined : people.data.find((row) => row.id === otherId);

  return (
    <DestinationScreen id="person-merge" isBelowTab>
      {other ? (
        <Chooser
          // A new choice for each pair: what was chosen for one person never carries to the next.
          key={other.id}
          personId={personId}
          otherId={other.id}
          onPickAgain={() => {
            setOtherId(null);
          }}
        />
      ) : (
        <Picker person={person} people={people.data} onPick={setOtherId} />
      )}
    </DestinationScreen>
  );
}

/** The other person, from the directory, found by any name as in the People list. */
function Picker({
  person,
  people,
  onPick,
}: {
  person: PersonRow;
  people: readonly PersonRow[];
  onPick: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const links = useQuery<PersonWorkspaceRow>(PERSON_WORKSPACES_QUERY);
  const aliases = useQuery<AliasRow>(PERSON_ALIASES_QUERY);
  const [query, setQuery] = useState('');
  const [now] = useState(() => Date.now());
  const entries = useMemo(
    () =>
      buildDirectory({
        people: people.filter((row) => row.id !== person.id),
        links: links.data,
        aliases: aliases.data,
        waitingLinks: [],
        waitingItems: [],
        now,
      }),
    [people, person.id, links.data, aliases.data, now],
  );
  const shown = filterDirectory(entries, { ...NO_FILTER, query }, locale);

  return (
    <View style={styles.page} testID="merge-picker">
      <Text variant="title" isContent>
        {t('people.merge_pick', { name: person.display_name })}
      </Text>
      {entries.length === 0 ? (
        <Text color="muted" testID="merge-nobody">
          {t('people.merge_nobody')}
        </Text>
      ) : (
        <>
          <TextField
            label={t('people.search')}
            hint={t('people.search_hint')}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            returnKeyType="search"
            testID="merge-search"
          />
          <View aria-live="polite" accessibilityLiveRegion="polite">
            <Text variant="caption" color="muted" testID="merge-count">
              {t('people.count', { count: shown.length })}
            </Text>
          </View>
          <View role="list" aria-label={t('people.merge_pick_list')} testID="merge-candidates">
            {shown.map((entry) => (
              <View key={entry.id} role="listitem">
                <ListItem
                  title={entry.name}
                  subtitle={[entry.nameAlt, t(RELATIONSHIP_LABELS[entry.relationship])]
                    .filter(Boolean)
                    .join(' · ')}
                  leading={<Avatar name={entry.name} />}
                  onPress={() => {
                    onPick(entry.id);
                  }}
                  testID={`merge-pick-${entry.id}`}
                />
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

/**
 * The two people side by side: the page's person on the start side, the picked one on the end side, whichever stays, so
 * a column never jumps when the owner changes who stays.
 */
function Chooser({
  personId,
  otherId,
  onPickAgain,
}: {
  personId: string;
  otherId: string;
  onPickAgain: () => void;
}) {
  const { t } = useI18n();
  const people = useQuery<PersonDetailRow>(MERGE_PEOPLE_QUERY, [personId, otherId]);
  const links = useQuery<LinkRow>(MERGE_ITEM_LINKS_QUERY, [personId, otherId]);
  const facts = useQuery<FactRow>(MERGE_FACTS_QUERY, [personId, otherId]);
  const aliases = useQuery<AliasRow>(PERSON_ALIASES_QUERY);
  const workspaceLinks = useQuery<PersonWorkspaceRow>(PERSON_WORKSPACES_QUERY);
  const [keptId, setKeptId] = useState(personId);
  const [chosen, setChosen] = useState<Partial<Record<MergeField, string>>>({});
  const [isConfirming, setIsConfirming] = useState(false);
  const [now] = useState(() => Date.now());
  const { run, isBusy } = useUndoable({
    failed: 'people.merge_failed',
    undo: 'people.undo',
    undone: 'people.merge_undone',
    undoFailed: 'people.merge_undo_failed',
  });

  const start = people.data.find((row) => row.id === personId);
  const end = people.data.find((row) => row.id === otherId);
  // One of the two went meanwhile: the screen around picks again as soon as its list has it too.
  if (people.isLoading || !start || !end) return <Loading />;
  const kept = keptId === start.id ? start : end;
  const other = kept === start ? end : start;
  const choices = fieldChoicesOf(kept, other, chosen);
  const preview = mergePreviewOf({
    kept,
    other,
    links: links.data,
    aliases: aliases.data,
    facts: facts.data,
    workspaceLinks: workspaceLinks.data,
    now,
  });
  const valueIn = (person: PersonDetailRow, choice: FieldChoice) =>
    person === kept ? choice.kept : choice.other;

  const merge = async () => {
    setIsConfirming(false);
    const args = mergeArgsOf(kept, other, choices);
    const isDone = await run(async (client) => {
      const command = await client.write(mergePeople, args);
      // What the merge did on this device, as it recorded it: exactly what the undo takes back.
      const steps = await stepsOf(client, command);
      return {
        message: t('people.merged', {
          from: other.display_name,
          into: args.patch?.display_name ?? kept.display_name,
        }),
        ...(steps && { undo: (writer: Client) => runSteps(writer, steps) }),
      };
    });
    if (!isDone) return;
    // Back to the page this screen came from when its person stays. When they went, their page is gone: to the list,
    // and from there to the page of the person that stays, so Back never shows a person that is no longer there.
    if (kept.id === personId) {
      router.dismissTo(`/people/${personId}`);
    } else {
      router.dismissTo('/people');
      router.push(`/people/${kept.id}`);
    }
  };

  return (
    <View style={styles.page} testID="merge-chooser">
      <View style={styles.block}>
        <Text variant="label" color="muted">
          {t('people.merge_keep')}
        </Text>
        <WhoStays people={[start, end]} keptId={kept.id} onKeep={setKeptId} />
        <Text variant="caption" color="muted">
          {t('people.merge_keep_hint')}
        </Text>
      </View>

      <View style={styles.block} testID="merge-fields">
        <Text variant="heading" isHeading>
          {t('people.merge_fields')}
        </Text>
        {choices.length === 0 ? (
          <Text color="muted" testID="merge-same">
            {t('people.merge_same')}
          </Text>
        ) : (
          <>
            <Text variant="caption" color="muted">
              {t('people.merge_fields_hint')}
            </Text>
            {choices.map((choice) => (
              <FieldRow
                key={choice.field}
                choice={choice}
                options={[start, end].map((person) => ({
                  person,
                  value: valueIn(person, choice),
                  isChosen: (person === other) === choice.takesOther,
                }))}
                onChoose={(personId) => {
                  setChosen((current) => ({ ...current, [choice.field]: personId }));
                }}
              />
            ))}
          </>
        )}
      </View>

      <View style={styles.block} testID="merge-preview">
        <Text variant="heading" isHeading isContent>
          {t('people.merge_moves', { name: kept.display_name })}
        </Text>
        <View role="list" style={styles.counts}>
          <Count testID="merge-items">
            {t('people.merge_items', { count: preview.items })}
            {preview.sharedItems > 0 &&
              ` ${t('people.merge_items_shared', { count: preview.sharedItems })}`}
          </Count>
          <Count testID="merge-names">
            {t('people.merge_names', { count: preview.names.length })}
            {preview.names.length > 0 && `: ${preview.names.join('، ')}`}
          </Count>
          <Count testID="merge-facts">{t('people.merge_facts', { count: preview.facts })}</Count>
          <Count testID="merge-businesses">
            {t('people.merge_businesses', { count: preview.businesses })}
          </Count>
        </View>
        <Text color="muted" isContent testID="merge-goes">
          {t('people.merge_goes', { name: other.display_name })}
        </Text>
      </View>

      <View style={styles.actions}>
        <Button
          icon="merge"
          label={t('people.merge')}
          onPress={() => {
            setIsConfirming(true);
          }}
          isBusy={isBusy}
          testID="merge-start"
        />
        <Button kind="secondary" label={t('people.merge_other')} onPress={onPickAgain} />
      </View>

      <Dialog
        isOpen={isConfirming}
        onClose={() => {
          setIsConfirming(false);
        }}
        title={t('people.merge_confirm_title', {
          from: other.display_name,
          into: kept.display_name,
        })}
        message={t('people.merge_confirm_message', {
          from: other.display_name,
          into: kept.display_name,
        })}
        actions={[
          {
            label: t('people.merge'),
            onPress: () => void merge(),
            testID: 'merge-confirm',
          },
          {
            kind: 'secondary',
            label: t('people.cancel'),
            onPress: () => {
              setIsConfirming(false);
            },
          },
        ]}
      />
    </View>
  );
}

/** The two people, side by side: which one stays. */
function WhoStays({
  people,
  keptId,
  onKeep,
}: {
  people: readonly PersonDetailRow[];
  keptId: string;
  onKeep: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <ChoiceCards
      label={t('people.merge_keep')}
      value={keptId}
      onChange={onKeep}
      testID="merge-keep"
      cards={people.map((person) => ({
        value: person.id,
        label: person.display_name,
        testID: `merge-keep-${person.id}`,
        children: (
          <>
            <Avatar name={person.display_name} size={48} />
            <Text variant="label" isContent numberOfLines={2}>
              {person.display_name}
            </Text>
            <Text variant="caption" color="muted">
              {t(RELATIONSHIP_LABELS[relationshipOf(person.relationship)])}
            </Text>
            {person.id === keptId && <Badge tone="success" label={t('people.merge_stays')} />}
          </>
        ),
      }))}
    />
  );
}

/** A field where the two differ: its two values side by side, one of them chosen. */
function FieldRow({
  choice,
  options,
  onChoose,
}: {
  choice: FieldChoice;
  options: readonly { person: PersonDetailRow; value: string | null; isChosen: boolean }[];
  onChoose: (personId: string) => void;
}) {
  const { t } = useI18n();
  const field = t(FIELD_LABELS[choice.field]);
  const shown = (value: string | null) => {
    if (value === null) return t('people.merge_empty');
    if (choice.field === 'relationship') return t(RELATIONSHIP_LABELS[relationshipOf(value)]);
    return LTR_FIELDS.has(choice.field) ? isolated(value) : value;
  };
  return (
    <View style={styles.field}>
      <Text variant="label" color="muted">
        {field}
      </Text>
      <ChoiceCards
        label={field}
        value={options.find((option) => option.isChosen)?.person.id}
        onChange={onChoose}
        testID={`merge-field-${choice.field}`}
        cards={options.map(({ person, value }) => ({
          value: person.id,
          label: t('people.merge_option', { field, value: shown(value) }),
          testID: `merge-field-${choice.field}-${person.id}`,
          children: (
            <Text
              isContent={value !== null && choice.field !== 'relationship'}
              color={value === null ? 'muted' : 'text'}
              numberOfLines={choice.field === 'notes' ? 4 : 2}
            >
              {shown(value)}
            </Text>
          ),
        }))}
      />
    </View>
  );
}

function Count({ testID, children }: { testID: string; children: ReactNode }) {
  return (
    <View role="listitem">
      <Text testID={testID}>{children}</Text>
    </View>
  );
}

function Loading() {
  const { t } = useI18n();
  return (
    <View aria-busy aria-label={t('people.loading')} role="progressbar" testID="merge-loading">
      <Skeleton width="60%" />
      <Skeleton width="80%" />
      <Skeleton width="70%" />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignSelf: 'stretch', gap: SPACING.xl },
  block: { gap: SPACING.sm },
  field: { gap: SPACING.xs },
  counts: { gap: SPACING.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, alignItems: 'center' },
});
