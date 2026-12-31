// SPDX-License-Identifier: AGPL-3.0-only
// The model picker of Settings → AI models (F0.9, T0.9-07): only the models the task can use (the server filters by the
// task's capabilities, F0.9 AC 2), each with its price, context, ZDR and batch flags and its last eval score for this
// task, or "not evaluated" (03-ai §1.7). For a voice task it repeats the voice cost rule (D-105).
import type { Format, I18n } from '@dawwen/i18n';
import { Badge, ListItem, Sheet, SPACING, Text, TextField } from '@dawwen/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../../i18n';
import { useReaderFormat } from '../../notifications/unread';
import {
  type CatalogModel,
  contextThousands,
  type EvalScore,
  isVoiceTask,
  pickerList,
  pricePerMillion,
  shownId,
  type TaskConfig,
} from './model';

/** More rows make a slow phone wait; typing narrows the list. */
const SHOWN = 40;

/** Price and context, as one line. */
export function modelDetails(
  { t }: Pick<I18n, 't'>,
  format: Pick<Format, 'money' | 'number' | 'phrases'>,
  model: Pick<CatalogModel, 'kind' | 'price' | 'context_length'>,
): string {
  const price = pricePerMillion(model);
  const parts = [
    price
      ? t('ai_models.price', {
          input: format.money(price.input, 'USD'),
          output: format.money(price.output, 'USD'),
        })
      : t('ai_models.price_speech'),
  ];
  if (model.context_length !== null)
    parts.push(
      t('ai_models.context', { tokens: format.number(contextThousands(model.context_length)) }),
    );
  return format.phrases(parts);
}

/** The eval score of a model for the task, or a warning that it has none. */
export function EvalBadge({ score }: { score: EvalScore | null | undefined }) {
  const { t } = useI18n();
  if (!score)
    return <Badge tone="warning" icon="triangle-alert" label={t('ai_models.eval_not_evaluated')} />;
  const rounded = Math.round(score.score);
  return score.floors_met ? (
    <Badge tone="success" label={t('ai_models.eval_score', { score: rounded })} />
  ) : (
    <Badge tone="danger" label={t('ai_models.eval_below_floor', { score: rounded })} />
  );
}

export function ModelPicker({
  task,
  title,
  models,
  error,
  hidden,
  isOpen,
  onClose,
  onChoose,
}: {
  task: TaskConfig;
  title: string;
  /** Undefined while they load. */
  models: readonly CatalogModel[] | undefined;
  error: string | undefined;
  /** Already in the chain. */
  hidden: readonly string[];
  isOpen: boolean;
  onClose: () => void;
  onChoose: (model: CatalogModel) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const { format } = useReaderFormat();
  const [query, setQuery] = useState('');
  const list = pickerList(
    (models ?? []).filter((model) => !hidden.includes(model.model_id)),
    query,
  );
  return (
    <Sheet isOpen={isOpen} onClose={onClose} title={title} closeLabel={t('ai_models.cancel')}>
      <View style={styles.content} testID="ai-model-picker">
        {isVoiceTask(task) && (
          <Text color="muted" testID="ai-model-picker-cost-rule">
            {t('ai_models.tts_cost_rule')}
          </Text>
        )}
        <TextField
          label={t('ai_models.models_search')}
          value={query}
          onChangeText={setQuery}
          direction="ltr"
          autoCapitalize="none"
          testID="ai-model-search"
        />
        {error !== undefined && (
          <Text color="danger" testID="ai-model-picker-error">
            {error}
          </Text>
        )}
        {models !== undefined && list.length === 0 && (
          <Text color="muted">{t('ai_models.models_empty')}</Text>
        )}
        <View role="list">
          {list.slice(0, SHOWN).map((model) => (
            <View role="listitem" key={model.model_id}>
              <ListItem
                title={shownId(task, model.model_id)}
                subtitle={modelDetails(i18n, format, model)}
                onPress={() => {
                  onChoose(model);
                }}
                trailing={
                  <View style={styles.badges}>
                    {model.has_zdr && <Badge tone="accent" label={t('ai_models.zdr')} />}
                    {model.has_batch && <Badge label={t('ai_models.batch')} />}
                    <EvalBadge score={model.eval_score} />
                  </View>
                }
                testID={`ai-model-option-${model.model_id}`}
              />
            </View>
          ))}
        </View>
        {list.length > SHOWN && (
          <Text color="muted" testID="ai-model-picker-more">
            {t('ai_models.models_more', { count: list.length - SHOWN })}
          </Text>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { gap: SPACING.md },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.xs },
});
