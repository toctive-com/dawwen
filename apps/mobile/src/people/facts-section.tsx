// SPDX-License-Identifier: AGPL-3.0-only
// The Facts section of the person page (E4 F4.4 Behavior 5, D-052, D-090, T4.4-15): the facts the owner accepted, with
// edit and delete; above them the pending suggestions of F3.6 with «احفظ» and «لأ», never one about health, religion or
// politics (the filter of core, in facts.ts); and the person's sensitive facts in their own labelled group, which the
// owner adds only by typing one and confirming it with a tap. Every change is an online command (fact-writer.ts):
// offline, or while the app has no writer, the section shows what the device has and no controls.
import { isSensitiveFactText, MEMORY_FACT_MAX } from '@dawwen/core';
import { Badge, Button, Dialog, IconButton, SPACING, Text, TextField, useToast } from '@dawwen/ui';
import { useQuery, useSyncStatus } from '@dawwen/sync/client';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { type FactWriter, useFactWriter } from './fact-writer';
import { factGroups, type FactRow, PERSON_FACTS_QUERY, type SensitiveFact } from './facts';
import { type PersonSectionProps, registerPersonSection, SectionFrame } from './sections';

type Translate = ReturnType<typeof useI18n>['t'];

/** Why a typed fact cannot be saved, or null. */
function factProblem(text: string, t: Translate) {
  const fact = text.trim();
  if (fact.length === 0) return t('people.facts_error_required');
  if (fact.length > MEMORY_FACT_MAX) return t('people.error_too_long', { max: MEMORY_FACT_MAX });
  return null;
}

function FactsSection({ person }: PersonSectionProps) {
  const { t } = useI18n();
  const facts = useQuery<FactRow>(PERSON_FACTS_QUERY, [person.id]);
  const groups = useMemo(() => factGroups(facts.data, person.id), [facts.data, person.id]);
  const writer = useFactWriter();
  const { connected } = useSyncStatus();
  const online = writer !== undefined && connected ? writer : undefined;

  // Sensitive facts are only on the server: read them while online, again after each change.
  const [sensitive, setSensitive] = useState<readonly SensitiveFact[]>([]);
  const reload = useCallback(() => {
    if (!online) return;
    online.sensitiveFacts(person.id).then(setSensitive, () => {
      setSensitive([]);
    });
  }, [online, person.id]);
  useEffect(reload, [reload]);

  const isEmpty =
    groups.suggested.length === 0 && groups.accepted.length === 0 && sensitive.length === 0;
  return (
    <SectionFrame
      id="facts"
      title={t('people.section_facts')}
      count={groups.accepted.length + sensitive.length}
    >
      <View style={styles.body}>
        {groups.suggested.length > 0 && (
          <Group id="facts-suggested" title={t('people.facts_suggested')}>
            {groups.suggested.map((fact) => (
              <Suggestion key={fact.id} fact={fact} writer={online} />
            ))}
          </Group>
        )}
        {groups.accepted.length > 0 && (
          <View role="list" style={styles.list} testID="facts-accepted">
            {groups.accepted.map((fact) => (
              <Fact
                key={fact.id}
                fact={fact}
                isSensitive={false}
                writer={online}
                onChange={reload}
              />
            ))}
          </View>
        )}
        {sensitive.length > 0 && (
          <Group id="facts-sensitive" title={t('people.facts_sensitive')}>
            {sensitive.map((fact) => (
              <Fact key={fact.id} fact={fact} isSensitive writer={online} onChange={reload} />
            ))}
          </Group>
        )}
        {isEmpty && (
          <Text color="muted" testID="section-facts-empty">
            {t('people.section_empty')}
          </Text>
        )}
        {writer === undefined ? (
          <Text variant="caption" color="muted" testID="facts-soon">
            {t('people.facts_soon')}
          </Text>
        ) : online ? (
          <AddSensitive personId={person.id} writer={online} onAdded={reload} />
        ) : (
          <Text variant="caption" color="muted" testID="facts-offline">
            {t('people.facts_offline')}
          </Text>
        )}
      </View>
    </SectionFrame>
  );
}

function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <View style={styles.list} testID={id}>
      <Text variant="label" color="muted" isHeading>
        {title}
      </Text>
      <View role="list" style={styles.list}>
        {children}
      </View>
    </View>
  );
}

/** Runs a change, says how it went, and shows that it is working meanwhile. */
function useChange() {
  const { t } = useI18n();
  const toast = useToast();
  const [isBusy, setIsBusy] = useState(false);
  const change = async (work: () => Promise<void>, done: string): Promise<boolean> => {
    setIsBusy(true);
    try {
      await work();
      toast.show({ message: done, tone: 'success' });
      return true;
    } catch {
      toast.show({ message: t('people.facts_failed'), tone: 'danger' });
      return false;
    } finally {
      setIsBusy(false);
    }
  };
  return { isBusy, change };
}

/** A suggestion of F3.6 (D-052): nothing is kept until the owner presses «احفظ». */
function Suggestion({ fact, writer }: { fact: FactRow; writer: FactWriter | undefined }) {
  const { t } = useI18n();
  const { isBusy, change } = useChange();
  return (
    <View role="listitem" style={styles.item} testID={`fact-${fact.id}`}>
      <Text isContent style={styles.grow}>
        {fact.fact}
      </Text>
      {writer && (
        <View style={styles.actions}>
          <Button
            kind="secondary"
            icon="check"
            label={t('people.facts_accept')}
            isBusy={isBusy}
            onPress={() => void change(() => writer.accept(fact.id), t('people.facts_accepted'))}
            testID={`fact-accept-${fact.id}`}
          />
          <Button
            kind="quiet"
            label={t('people.facts_dismiss')}
            isDisabled={isBusy}
            onPress={() => void change(() => writer.dismiss(fact.id), t('people.facts_dismissed'))}
            testID={`fact-dismiss-${fact.id}`}
          />
        </View>
      )}
    </View>
  );
}

/** An accepted or a sensitive fact, with edit and delete, and a sensitive one with "not sensitive". */
function Fact({
  fact,
  isSensitive,
  writer,
  onChange,
}: {
  fact: { id: string; fact: string };
  isSensitive: boolean;
  writer: FactWriter | undefined;
  onChange?: () => void;
}) {
  const { t } = useI18n();
  const { isBusy, change } = useChange();
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isUnmarking, setIsUnmarking] = useState(false);

  const save = async () => {
    if (!writer || draft === null) return;
    const found = factProblem(draft, t);
    setProblem(found);
    if (found) return;
    if (draft.trim() === fact.fact) {
      setDraft(null);
      return;
    }
    // The owner's typing marks a normal fact sensitive when its text names health, religion or politics (F3.6
    // Behavior 4a): it moves to the sensitive group, and the message says so.
    const becomesSensitive = !isSensitive && isSensitiveFactText(draft);
    const done = becomesSensitive ? t('people.facts_saved_sensitive') : t('people.facts_saved');
    if (await change(() => writer.edit(fact.id, draft.trim()), done)) {
      setDraft(null);
      onChange?.();
    }
  };

  if (draft !== null && writer) {
    return (
      <View role="listitem" style={styles.editor} testID={`fact-${fact.id}`}>
        <TextField
          label={t('people.facts_field')}
          value={draft}
          onChangeText={(text) => {
            setDraft(text);
            setProblem(null);
          }}
          onSubmitEditing={() => void save()}
          error={problem ?? undefined}
          maxLength={MEMORY_FACT_MAX + 20}
          returnKeyType="done"
          testID={`fact-field-${fact.id}`}
        />
        <View style={styles.actions}>
          <Button
            kind="secondary"
            label={t('people.facts_save')}
            isBusy={isBusy}
            onPress={() => void save()}
            testID={`fact-save-${fact.id}`}
          />
          <Button
            kind="quiet"
            label={t('people.facts_cancel')}
            onPress={() => {
              setDraft(null);
              setProblem(null);
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View role="listitem" style={styles.item} testID={`fact-${fact.id}`}>
      <Text isContent style={styles.grow}>
        {fact.fact}
      </Text>
      {isSensitive && <Badge icon="lock" label={t('people.facts_sensitive_marker')} />}
      {writer && (
        <View style={styles.actions}>
          <IconButton
            icon="pencil"
            label={t('people.facts_edit', { fact: fact.fact })}
            onPress={() => {
              setDraft(fact.fact);
            }}
            testID={`fact-edit-${fact.id}`}
          />
          <IconButton
            icon="trash-2"
            label={t('people.facts_delete', { fact: fact.fact })}
            isDisabled={isBusy}
            onPress={() => {
              setIsDeleting(true);
            }}
            testID={`fact-delete-${fact.id}`}
          />
          {isSensitive && (
            <Button
              kind="quiet"
              label={t('people.facts_unmark')}
              isDisabled={isBusy}
              onPress={() => {
                setIsUnmarking(true);
              }}
              testID={`fact-unmark-${fact.id}`}
            />
          )}
          <Dialog
            isOpen={isUnmarking}
            onClose={() => {
              setIsUnmarking(false);
            }}
            title={t('people.facts_unmark_title')}
            message={t('people.facts_unmark_message')}
            actions={[
              {
                label: t('people.facts_unmark_confirm'),
                isBusy,
                onPress: () => {
                  void change(() => writer.unmark(fact.id), t('people.facts_unmarked')).then(() => {
                    setIsUnmarking(false);
                    onChange?.();
                  });
                },
                testID: `fact-unmark-confirm-${fact.id}`,
              },
              {
                kind: 'secondary',
                label: t('people.facts_cancel'),
                onPress: () => {
                  setIsUnmarking(false);
                },
              },
            ]}
          >
            <Text isContent>{fact.fact}</Text>
          </Dialog>
          <Dialog
            isOpen={isDeleting}
            onClose={() => {
              setIsDeleting(false);
            }}
            title={t('people.facts_delete_title')}
            message={fact.fact}
            actions={[
              {
                kind: 'danger',
                label: t('people.facts_delete_confirm'),
                isBusy,
                onPress: () => {
                  void change(() => writer.forget(fact.id), t('people.facts_deleted')).then(() => {
                    setIsDeleting(false);
                    onChange?.();
                  });
                },
                testID: `fact-delete-confirm-${fact.id}`,
              },
              {
                kind: 'secondary',
                label: t('people.facts_cancel'),
                onPress: () => {
                  setIsDeleting(false);
                },
              },
            ]}
          />
        </View>
      )}
    </View>
  );
}

/**
 * «ضيف معلومة حساسة» (D-090): the owner types a health, religion or political fact, and it is stored only after a
 * confirm tap that says what a sensitive fact is. Closing the question stores nothing.
 */
function AddSensitive({
  personId,
  writer,
  onAdded,
}: {
  personId: string;
  writer: FactWriter;
  onAdded: () => void;
}) {
  const { t } = useI18n();
  const { isBusy, change } = useChange();
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  if (draft === null) {
    return (
      <View style={styles.actions}>
        <Button
          kind="secondary"
          icon="lock"
          label={t('people.facts_add_sensitive')}
          onPress={() => {
            setDraft('');
          }}
          testID="facts-add-sensitive"
        />
      </View>
    );
  }

  const close = () => {
    setDraft(null);
    setProblem(null);
    setIsConfirming(false);
  };
  return (
    <View style={styles.editor} testID="facts-sensitive-form">
      <TextField
        label={t('people.facts_sensitive_field')}
        hint={t('people.facts_sensitive_hint')}
        value={draft}
        onChangeText={(text) => {
          setDraft(text);
          setProblem(null);
        }}
        error={problem ?? undefined}
        maxLength={MEMORY_FACT_MAX + 20}
        testID="facts-sensitive-field"
      />
      <View style={styles.actions}>
        <Button
          kind="secondary"
          label={t('people.facts_save')}
          onPress={() => {
            const found = factProblem(draft, t);
            setProblem(found);
            if (!found) setIsConfirming(true);
          }}
          testID="facts-sensitive-save"
        />
        <Button kind="quiet" label={t('people.facts_cancel')} onPress={close} />
      </View>
      <Dialog
        isOpen={isConfirming}
        onClose={() => {
          setIsConfirming(false);
        }}
        title={t('people.facts_confirm_title')}
        message={t('people.facts_confirm_message')}
        actions={[
          {
            label: t('people.facts_confirm_save'),
            isBusy,
            onPress: () => {
              void change(
                () => writer.addSensitive(personId, draft.trim()),
                t('people.facts_saved'),
              ).then((isSaved) => {
                setIsConfirming(false);
                if (!isSaved) return;
                close();
                onAdded();
              });
            },
            testID: 'facts-sensitive-confirm',
          },
          {
            kind: 'secondary',
            label: t('people.facts_cancel'),
            onPress: () => {
              setIsConfirming(false);
            },
          },
        ]}
      >
        <Text isContent>{draft.trim()}</Text>
      </Dialog>
    </View>
  );
}

// F4.4 Behavior 5: after the notes (60), where sections.tsx keeps its slot.
registerPersonSection({ id: 'facts', order: 70, Component: FactsSection });

const styles = StyleSheet.create({
  body: { gap: SPACING.md },
  list: { gap: SPACING.sm },
  item: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  editor: { gap: SPACING.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
});
