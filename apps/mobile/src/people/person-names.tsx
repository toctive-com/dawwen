// SPDX-License-Identifier: AGPL-3.0-only
// The names screen of a person (E4 F4.4 Behavior 2, T4.4-06): every name Dawwen knows the person by, in Arabic, Latin
// or Franco. The names that come from the person's own name change with a rename in the editor; the other names and
// nicknames are added and removed here through the online commands of `alias-writer.ts`.
import { ALIAS_MAX } from '@dawwen/core';
import { Button, Chip, Skeleton, SPACING, Text, TextField, useToast } from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { DestinationScreen } from '../shell/screen';
import { type AliasWriter, useAliasWriter } from './alias-writer';
import {
  type AliasRow,
  PERSON_ALIASES_QUERY,
  PERSON_QUERY,
  type PersonDetailRow,
} from './directory';
import { namesOf, newAliasProblem } from './names';

export function PersonNamesScreen({ personId }: { personId: string }) {
  const client = useSyncClient();
  if (!client) {
    return (
      <DestinationScreen id="person-names" isBelowTab>
        <Loading />
      </DestinationScreen>
    );
  }
  return <Names personId={personId} />;
}

function Names({ personId }: { personId: string }) {
  const { t, locale } = useI18n();
  const people = useQuery<PersonDetailRow>(PERSON_QUERY, [personId]);
  const aliases = useQuery<AliasRow>(PERSON_ALIASES_QUERY);
  const writer = useAliasWriter();
  const [now] = useState(() => Date.now());
  const person = people.data.find((row) => row.id === personId);
  const names = useMemo(
    () => person && namesOf(person, aliases.data, now, locale),
    [person, aliases.data, now, locale],
  );

  if (people.isLoading || aliases.isLoading) {
    return (
      <DestinationScreen id="person-names" isBelowTab>
        <Loading />
      </DestinationScreen>
    );
  }
  // A deleted person has no names to edit: their aliases no longer route (F4.4 Behavior 8).
  if (!person || !names) return <DestinationScreen id="person-names" isBelowTab />;

  return (
    <DestinationScreen id="person-names" isBelowTab>
      <View style={styles.page} testID="person-names-screen">
        <View style={styles.block} testID="names-own">
          <Text variant="label" color="muted" isHeading>
            {t('people.names_own')}
          </Text>
          <View role="list" style={styles.chips}>
            {names.own.map((name) => (
              <View key={name} role="listitem">
                <Text isContent>{name}</Text>
              </View>
            ))}
          </View>
          <View style={styles.row}>
            <Text variant="caption" color="muted" style={styles.grow}>
              {t('people.names_own_hint')}
            </Text>
            <Button
              kind="quiet"
              label={t('people.edit')}
              onPress={() => {
                router.push(`/people/${person.id}/edit`);
              }}
              testID="names-edit"
            />
          </View>
        </View>
        <View style={styles.block} testID="names-other">
          <Text variant="label" color="muted" isHeading>
            {t('people.names_other')}
          </Text>
          {names.others.length === 0 ? (
            <Text color="muted">{t('people.names_none')}</Text>
          ) : (
            <View role="list" style={styles.chips}>
              {names.others.map((name) => (
                <View key={name.norm} role="listitem" style={styles.alias}>
                  {writer ? (
                    <RemovableName personId={person.id} alias={name.alias} writer={writer} />
                  ) : (
                    <Text isContent>{name.alias}</Text>
                  )}
                  {name.isOld && (
                    <Text variant="caption" color="muted">
                      {t('people.names_old')}
                    </Text>
                  )}
                </View>
              ))}
            </View>
          )}
        </View>
        {writer ? (
          <AddName personId={person.id} names={names} writer={writer} />
        ) : (
          <Text color="muted" testID="names-soon">
            {t('people.aliases_soon')}
          </Text>
        )}
      </View>
    </DestinationScreen>
  );
}

function RemovableName({
  personId,
  alias,
  writer,
}: {
  personId: string;
  alias: string;
  writer: AliasWriter;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const { connected } = useSyncStatus();
  // The removal is an online command: offline the name is only shown.
  if (!connected) return <Text isContent>{alias}</Text>;
  return (
    <Chip
      label={alias}
      isContent
      removeLabel={t('people.alias_remove', { alias })}
      onRemove={() => {
        writer.remove(personId, alias).then(
          () => {
            toast.show({ message: t('people.alias_removed', { alias }) });
          },
          () => {
            toast.show({ message: t('people.alias_failed'), tone: 'danger' });
          },
        );
      }}
    />
  );
}

function AddName({
  personId,
  names,
  writer,
}: {
  personId: string;
  names: NonNullable<ReturnType<typeof namesOf>>;
  writer: AliasWriter;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const { connected } = useSyncStatus();
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<ReturnType<typeof newAliasProblem>>(null);
  const [isBusy, setIsBusy] = useState(false);

  const add = async () => {
    const found = newAliasProblem(typed, names);
    setProblem(found);
    if (found) return;
    const alias = typed.trim();
    setIsBusy(true);
    try {
      await writer.add(personId, alias);
      setTyped('');
      toast.show({ message: t('people.alias_added', { alias }), tone: 'success' });
    } catch {
      toast.show({ message: t('people.alias_failed'), tone: 'danger' });
    } finally {
      setIsBusy(false);
    }
  };

  const error =
    problem === 'required'
      ? t('people.error_required')
      : problem === 'too_long'
        ? t('people.error_too_long', { max: ALIAS_MAX })
        : problem === 'exists'
          ? t('people.alias_exists')
          : undefined;

  return (
    <View style={styles.block} testID="names-add">
      <TextField
        label={t('people.alias_new')}
        value={typed}
        onChangeText={(text) => {
          setTyped(text);
          setProblem(null);
        }}
        onSubmitEditing={() => void add()}
        hint={connected ? t('people.alias_hint') : t('people.aliases_offline')}
        error={error}
        isDisabled={!connected}
        maxLength={ALIAS_MAX + 20}
        returnKeyType="done"
        testID="names-new"
      />
      <View style={styles.row}>
        <Button
          kind="secondary"
          icon="plus"
          label={t('people.alias_add')}
          onPress={() => void add()}
          isDisabled={!connected}
          isBusy={isBusy}
          testID="names-add-button"
        />
      </View>
    </View>
  );
}

function Loading() {
  const { t } = useI18n();
  return (
    <View aria-busy aria-label={t('people.loading')} role="progressbar" testID="person-loading">
      <Skeleton width="50%" />
      <Skeleton width="70%" />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignSelf: 'stretch', gap: SPACING.xl },
  block: { gap: SPACING.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, alignItems: 'center' },
  alias: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexWrap: 'wrap' },
  grow: { flexGrow: 1, flexShrink: 1 },
});
