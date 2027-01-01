// SPDX-License-Identifier: AGPL-3.0-only
// The person editor (E4 F4.4 Behaviors 1, 3 and 8, T4.4-06): a new person, or the fields, businesses and roles of one,
// and the soft delete. Everything runs as local commands (T4.4-03), so it works offline. What it saves is planned in
// person-form.ts.
import {
  CommandError,
  createIdGenerator,
  createPerson,
  deletePerson,
  linkPersonWorkspace,
  PERSON_NAME_MAX,
  ROLE_TITLE_MAX,
  unlinkPersonWorkspace,
  updatePerson,
} from '@dawwen/core';
import {
  Button,
  Chip,
  Dialog,
  Skeleton,
  SPACING,
  Text,
  TextArea,
  TextField,
  useToast,
} from '@dawwen/ui';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { DestinationScreen } from '../shell/screen';
import {
  EDITOR_WORKSPACES_QUERY,
  PERSON_QUERY,
  PERSON_WORKSPACES_QUERY,
  type PersonDetailRow,
  type PersonWorkspaceRow,
  RELATIONSHIPS,
} from './directory';
import { RELATIONSHIP_LABELS } from './people-list';
import {
  businessChoices,
  type ChoiceRow,
  EMPTY_FORM,
  type FieldProblem,
  formOf,
  type FormProblems,
  phonePreview,
  type PersonForm,
  type PersonWrite,
  planSave,
  problemsOf,
} from './person-form';

const newId = createIdGenerator({
  now: () => Date.now(),
  randomBytes: (length) => globalThis.crypto.getRandomValues(new Uint8Array(length)),
});

/** Keeps a number such as "+201012345678" in one direction inside an Arabic sentence (Unicode isolates). */
const isolated = (text: string) => `\u2066${text}\u2069`;

/** `personId` edits that person; without one the editor makes a new person. */
export function PersonEditor({ personId }: { personId?: string }) {
  const client = useSyncClient();
  const id = personId === undefined ? 'person-new' : 'person-edit';
  if (!client) {
    return (
      <DestinationScreen id={id} isBelowTab>
        <Loading />
      </DestinationScreen>
    );
  }
  if (personId === undefined) return <Editor person={null} links={[]} />;
  return <ExistingPerson personId={personId} />;
}

function ExistingPerson({ personId }: { personId: string }) {
  const people = useQuery<PersonDetailRow>(PERSON_QUERY, [personId]);
  const links = useQuery<PersonWorkspaceRow>(PERSON_WORKSPACES_QUERY);
  const person = people.data.find((row) => row.id === personId);
  if (people.isLoading || links.isLoading) {
    return (
      <DestinationScreen id="person-edit" isBelowTab>
        <Loading />
      </DestinationScreen>
    );
  }
  // Deleted, here or on another device, or never synced: the registered "not here" state, with a way to all people.
  if (!person) return <DestinationScreen id="person-edit" isBelowTab />;
  return (
    <Editor
      // A new form when the row is another person's: the state of one person never carries to the next.
      key={person.id}
      person={person}
      links={links.data.filter((link) => link.person_id === person.id)}
    />
  );
}

function Editor({
  person,
  links,
}: {
  person: PersonDetailRow | null;
  links: readonly PersonWorkspaceRow[];
}) {
  const { t } = useI18n();
  const client = useSyncClient();
  const toast = useToast();
  const workspaces = useQuery<ChoiceRow>(EDITOR_WORKSPACES_QUERY);
  // The form as it was last saved: null for a person not made yet. A new person that is saved becomes an edit.
  const [saved, setSaved] = useState<PersonForm | null>(() => person && formOf(person, links));
  const [form, setForm] = useState<PersonForm>(saved ?? EMPTY_FORM);
  const [id] = useState(() => person?.id ?? newId());
  const [problems, setProblems] = useState<FormProblems>({});
  const [isPhoneKept, setIsPhoneKept] = useState(false);
  // A number is checked once the owner leaves the field, not at every digit of a number still being typed.
  const [isPhoneChecked, setIsPhoneChecked] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const choices = useMemo(
    () => businessChoices(workspaces.data, form.workspaces),
    [workspaces.data, form.workspaces],
  );
  const preview = phonePreview(form.phone);
  const change = (patch: Partial<PersonForm>) => {
    setForm((current) => ({ ...current, ...patch }));
  };
  const problemText = (problem: FieldProblem | undefined, max = PERSON_NAME_MAX) => {
    if (problem === 'required') return t('people.error_required');
    if (problem === 'too_long') return t('people.error_too_long', { max });
    if (problem === 'email') return t('people.error_email');
    return undefined;
  };

  const save = async () => {
    const found = problemsOf(form);
    setProblems(found);
    if (!client || Object.keys(found).length > 0) return;
    const plan = planSave(id, saved, form);
    setIsBusy(true);
    try {
      for (const write of plan.writes) await run(client, write);
    } catch (error) {
      // A command refuses only what the form did not check, or a person deleted on another device meanwhile.
      setIsBusy(false);
      const isGone = error instanceof CommandError && error.code === 'E_NOT_FOUND';
      toast.show({ message: t(isGone ? 'people.gone' : 'people.save_failed'), tone: 'danger' });
      return;
    }
    setIsBusy(false);
    setSaved(plan.saved);
    setForm(plan.saved);
    setIsPhoneKept(plan.isPhoneInvalid);
    toast.show({ message: t('people.saved'), tone: 'success' });
    // The person is saved either way (F4.4-AC2); with a number kept in the notes the editor stays to say so.
    if (plan.isPhoneInvalid) return;
    if (person === null) router.replace(`/people/${id}`);
    else if (router.canGoBack()) router.back();
    else router.replace(`/people/${id}`);
  };

  const remove = async () => {
    if (!client) return;
    setIsDeleting(false);
    try {
      await client.write(deletePerson, { id });
    } catch {
      toast.show({ message: t('people.save_failed'), tone: 'danger' });
      return;
    }
    toast.show({ message: t('people.deleted', { name: saved?.display_name ?? '' }) });
    // Back to the list, past the page of the person, which is gone now.
    router.dismissTo('/people');
  };

  const phoneHint =
    preview !== null && preview !== 'invalid'
      ? t('people.phone_saved_as', { e164: isolated(preview.e164) })
      : t('people.phone_hint');
  const phoneError = isPhoneKept
    ? t('people.phone_kept')
    : preview === 'invalid' && isPhoneChecked
      ? t('people.phone_invalid')
      : undefined;

  return (
    <DestinationScreen id={saved === null ? 'person-new' : 'person-edit'} isBelowTab>
      <View style={styles.form} testID="person-editor">
        <TextField
          label={t('people.field_name')}
          value={form.display_name}
          onChangeText={(display_name) => {
            change({ display_name });
          }}
          error={problemText(problems.display_name)}
          autoFocus={person === null}
          autoComplete="name"
          maxLength={PERSON_NAME_MAX + 20}
          testID="person-field-name"
        />
        <TextField
          label={t('people.field_name_alt')}
          value={form.name_alt}
          onChangeText={(name_alt) => {
            change({ name_alt });
          }}
          error={problemText(problems.name_alt)}
          maxLength={PERSON_NAME_MAX + 20}
          testID="person-field-name-alt"
        />
        <TextField
          label={t('people.field_phone')}
          value={form.phone}
          onChangeText={(phone) => {
            setIsPhoneKept(false);
            change({ phone });
          }}
          onBlur={() => {
            setIsPhoneChecked(true);
          }}
          hint={phoneHint}
          error={phoneError}
          inputMode="tel"
          autoComplete="tel"
          direction="ltr"
          testID="person-field-phone"
        />
        <TextField
          label={t('people.field_email')}
          value={form.email}
          onChangeText={(email) => {
            change({ email });
          }}
          error={problemText(problems.email)}
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          direction="ltr"
          testID="person-field-email"
        />
        <View style={styles.group} role="group" aria-label={t('people.field_relationship')}>
          <Text variant="label" color="muted">
            {t('people.field_relationship')}
          </Text>
          <View style={styles.chips}>
            {RELATIONSHIPS.map((relationship) => (
              <Chip
                key={relationship}
                label={t(RELATIONSHIP_LABELS[relationship])}
                isSelected={form.relationship === relationship}
                onPress={() => {
                  change({ relationship });
                }}
                testID={`person-relationship-${relationship}`}
              />
            ))}
          </View>
        </View>
        {choices.length > 0 && (
          <View style={styles.group} testID="person-businesses-field">
            <Text variant="label" color="muted">
              {t('people.businesses')}
            </Text>
            <View style={styles.chips}>
              {choices.map((workspace) => (
                <Chip
                  key={workspace.id}
                  label={workspace.name}
                  isContent
                  isSelected={workspace.id in form.workspaces}
                  onPress={() => {
                    const { [workspace.id]: role, ...rest } = form.workspaces;
                    change({
                      workspaces: role === undefined ? { ...rest, [workspace.id]: '' } : rest,
                    });
                  }}
                  testID={`person-business-${workspace.id}`}
                />
              ))}
            </View>
            {Object.keys(form.workspaces).length === 0 && (
              <Text variant="caption" color="muted">
                {t('people.personal_hint')}
              </Text>
            )}
            {choices
              .filter((workspace) => workspace.id in form.workspaces)
              .map((workspace) => (
                <TextField
                  key={workspace.id}
                  label={t('people.field_role', { business: workspace.name })}
                  value={form.workspaces[workspace.id] ?? ''}
                  onChangeText={(role) => {
                    change({ workspaces: { ...form.workspaces, [workspace.id]: role } });
                  }}
                  hint={t('people.role_hint')}
                  error={problemText(problems[`role:${workspace.id}`], ROLE_TITLE_MAX)}
                  maxLength={ROLE_TITLE_MAX + 20}
                  testID={`person-role-${workspace.id}`}
                />
              ))}
          </View>
        )}
        <TextArea
          label={t('people.field_notes')}
          value={form.notes}
          onChangeText={(notes) => {
            change({ notes });
          }}
          testID="person-field-notes"
        />
        <View style={styles.actions}>
          <Button
            label={t('people.save')}
            onPress={() => void save()}
            isBusy={isBusy}
            testID="person-save"
          />
          {saved !== null && (
            <Button
              kind="danger"
              icon="trash-2"
              label={t('people.delete')}
              onPress={() => {
                setIsDeleting(true);
              }}
              testID="person-delete"
            />
          )}
        </View>
      </View>
      <Dialog
        isOpen={isDeleting}
        onClose={() => {
          setIsDeleting(false);
        }}
        title={t('people.delete_title', { name: saved?.display_name ?? '' })}
        message={t('people.delete_message')}
        actions={[
          {
            kind: 'danger',
            label: t('people.delete'),
            onPress: () => void remove(),
            testID: 'person-delete-confirm',
          },
          {
            kind: 'secondary',
            label: t('people.cancel'),
            onPress: () => {
              setIsDeleting(false);
            },
          },
        ]}
      />
    </DestinationScreen>
  );
}

type Client = NonNullable<ReturnType<typeof useSyncClient>>;

/** One planned write, as its command. Each is its own action group, undone on its own (02 §5.4). */
function run(client: Client, write: PersonWrite): Promise<string> {
  switch (write.command) {
    case 'create':
      return client.write(createPerson, write.args);
    case 'update':
      return client.write(updatePerson, write.args);
    case 'link':
      return client.write(linkPersonWorkspace, write.args);
    case 'unlink':
      return client.write(unlinkPersonWorkspace, write.args);
  }
}

function Loading() {
  const { t } = useI18n();
  return (
    <View aria-busy aria-label={t('people.loading')} role="progressbar" testID="person-loading">
      <Skeleton width="60%" />
      <Skeleton width="80%" />
      <Skeleton width="70%" />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { alignSelf: 'stretch', gap: SPACING.lg },
  group: { gap: SPACING.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, alignItems: 'center' },
});
