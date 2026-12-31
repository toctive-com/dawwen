// SPDX-License-Identifier: AGPL-3.0-only
// The vocabulary of a workspace (F4.1 "Fields", user story 4): words of the business that transcription (F2.1) and
// filing (F2.6) should know, each with its other spellings and a kind. The words are saved with the rest of the sheet.
// Aliases of the workspace itself, with their script tags and the "learned" badge, are the editor of T2.6-08.
import { VOCABULARY_TERM_MAX, vocabularyKindSchema, type VocabularyTerm } from '@dawwen/core';
import {
  Button,
  IconButton,
  SegmentedControl,
  SPACING,
  Text,
  TextField,
  useTheme,
} from '@dawwen/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { addTerm, type TermProblem, WORKSPACE_LIMITS } from './workspace-form';

type Kind = VocabularyTerm['kind'];

/** These show at the field of the spellings, the others at the word. */
const isOfSpellings = (problem: TermProblem) =>
  problem === 'too_many_variants' || problem === 'variant_too_long';

export function VocabularyEditor({
  vocabulary,
  onChange,
}: {
  vocabulary: readonly VocabularyTerm[];
  onChange: (vocabulary: VocabularyTerm[]) => void;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const [term, setTerm] = useState('');
  const [variants, setVariants] = useState('');
  const [kind, setKind] = useState<Kind>('product');
  const [problem, setProblem] = useState<TermProblem>();
  const max = WORKSPACE_LIMITS.vocabulary;
  const kindLabel = (value: Kind) => t(`vocabulary_kinds.${value}`);

  const add = () => {
    const result = addTerm(vocabulary, { term, variants, kind });
    if ('problem' in result) {
      setProblem(result.problem);
      return;
    }
    onChange(result.vocabulary);
    setTerm('');
    setVariants('');
    setProblem(undefined);
  };

  const problemText = {
    required: t('workspaces.term_required'),
    taken: t('workspaces.term_taken'),
    too_many_variants: t('workspaces.term_too_many_variants', {
      max: WORKSPACE_LIMITS.variants,
    }),
    variant_too_long: t('workspaces.term_variant_too_long', { max: WORKSPACE_LIMITS.term }),
    full: t('workspaces.vocabulary_full', { max }),
  };

  return (
    <View style={styles.section} testID="vocabulary">
      <Text variant="heading" isHeading>
        {t('workspaces.vocabulary')}
      </Text>
      <Text variant="caption" color="muted">
        {t('workspaces.vocabulary_hint')}
      </Text>
      <Text variant="caption" color="muted" testID="vocabulary-count">
        {t('workspaces.vocabulary_count', { count: vocabulary.length, max })}
      </Text>
      {vocabulary.length === 0 ? (
        <Text color="muted">{t('workspaces.vocabulary_empty')}</Text>
      ) : (
        <View role="list">
          {vocabulary.map((entry, index) => (
            <View
              key={entry.term}
              role="listitem"
              style={[styles.term, { borderColor: colors.border }]}
              testID={`term-${String(index)}`}
            >
              <View style={styles.termText}>
                <Text isContent>{entry.term}</Text>
                <Text variant="caption" color="muted">
                  {kindLabel(entry.kind)}
                </Text>
                {entry.variants.length > 0 && (
                  <Text variant="caption" isContent>
                    {entry.variants.join(' · ')}
                  </Text>
                )}
              </View>
              <IconButton
                icon="x"
                label={t('workspaces.term_remove', { term: entry.term })}
                onPress={() => onChange(vocabulary.filter((_, other) => other !== index))}
              />
            </View>
          ))}
        </View>
      )}
      <TextField
        label={t('workspaces.term')}
        value={term}
        onChangeText={(value) => {
          setTerm(value);
          setProblem(undefined);
        }}
        maxLength={VOCABULARY_TERM_MAX}
        error={problem && !isOfSpellings(problem) ? problemText[problem] : undefined}
        testID="term"
      />
      <TextField
        label={t('workspaces.term_variants')}
        hint={t('workspaces.term_variants_hint')}
        value={variants}
        onChangeText={(value) => {
          setVariants(value);
          setProblem(undefined);
        }}
        error={problem && isOfSpellings(problem) ? problemText[problem] : undefined}
        testID="term-variants"
      />
      <SegmentedControl
        label={t('workspaces.term_kind')}
        options={vocabularyKindSchema.options.map((value) => ({
          value,
          label: kindLabel(value),
        }))}
        value={kind}
        onChange={setKind}
      />
      <Button
        label={t('workspaces.term_add')}
        kind="secondary"
        icon="plus"
        onPress={add}
        isDisabled={vocabulary.length >= max}
        testID="term-add"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACING.sm },
  term: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingStart: SPACING.md,
    paddingVertical: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  termText: { flex: 1, gap: 2 },
});
