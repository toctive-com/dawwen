// SPDX-License-Identifier: AGPL-3.0-only
// "Try this model" in one task of Settings → AI models (F0.9, T0.9-08; 03-ai §1.7): the owner picks a stored synthetic
// sample and a model, the server runs the sample with the current main model and with that model, and the two answers
// show side by side with their cost and latency. The samples load only when the owner opens the part, and nothing is
// saved: choosing the model for real stays the editor's Save.
import { RequestError } from '@dawwen/api-client';
import { errorText } from '@dawwen/i18n';
import { Badge, Button, SPACING, Text } from '@dawwen/ui';
import { RadioList } from '@dawwen/ui/radio-list';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../../i18n';
import { useReaderFormat } from '../../notifications/unread';
import { useAiModelsApi } from './api';
import {
  costCompared,
  shownId,
  type TaskConfig,
  TRY_COST_RUNS,
  tryCostOf,
  type TryResult,
  type TryRun,
  type TrySample,
} from './model';

const codeOf = (failure: unknown) =>
  failure instanceof RequestError ? failure.code : 'E_INTERNAL';

export function TryModel({
  task,
  model,
  onChooseModel,
}: {
  task: TaskConfig;
  /** The model to try; undefined until one is chosen. */
  model: string | undefined;
  /** Opens the picker of the editor; its choice comes back as `model`. */
  onChooseModel: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const api = useAiModelsApi();
  const [samples, setSamples] = useState<TrySample[]>();
  const [isOpen, setIsOpen] = useState(false);
  const [sample, setSample] = useState<string>();
  const [result, setResult] = useState<TryResult>();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string>();

  const open = () => {
    setIsOpen(true);
    setError(undefined);
    api.samples(task.task_key).then(
      (loaded) => {
        setSamples(loaded);
        setSample((chosen) => chosen ?? loaded[0]?.id);
      },
      (failure: unknown) => {
        setError(errorText(i18n, codeOf(failure)));
      },
    );
  };

  const run = async () => {
    if (model === undefined || sample === undefined) return;
    setIsBusy(true);
    setError(undefined);
    setResult(undefined);
    try {
      setResult(await api.tryModel({ task_key: task.task_key, model, sample_id: sample }));
    } catch (failure) {
      setError(errorText(i18n, codeOf(failure)));
    } finally {
      setIsBusy(false);
    }
  };

  if (!isOpen) {
    return (
      <View style={styles.group}>
        <Text variant="heading" isHeading>
          {t('ai_models.try.heading')}
        </Text>
        <Text color="muted">{t('ai_models.try.hint')}</Text>
        <View style={styles.actions}>
          <Button
            kind="secondary"
            icon="cpu"
            label={t('ai_models.try.open')}
            onPress={open}
            testID="ai-try-open"
          />
        </View>
      </View>
    );
  }

  const compared = result && costCompared(result.current, result.tried);
  return (
    <View style={styles.group} testID="ai-try">
      <Text variant="heading" isHeading>
        {t('ai_models.try.heading')}
      </Text>
      <Text color="muted">{t('ai_models.try.hint')}</Text>
      {samples === undefined && error === undefined && (
        <Text color="muted">{t('ai_models.try.samples_loading')}</Text>
      )}
      {samples?.length === 0 && (
        <Text color="muted" testID="ai-try-no-samples">
          {t('ai_models.try.samples_none')}
        </Text>
      )}
      {samples !== undefined && samples.length > 0 && (
        <>
          <Text variant="label">{t('ai_models.try.samples')}</Text>
          <RadioList
            label={t('ai_models.try.samples')}
            rows={samples.map((one) => ({
              key: one.id,
              title: one.text,
              isContent: true,
              subtitle: t(`ai_models.try.source.${one.source}`),
              testID: `ai-try-sample-${one.id}`,
            }))}
            chosen={sample}
            onChoose={(key) => {
              setSample(key);
              setResult(undefined);
            }}
          />
          <Text testID="ai-try-model">
            {model === undefined
              ? t('ai_models.try.model_none')
              : t('ai_models.try.model', { model: shownId(task, model) })}
          </Text>
          <View style={styles.actions}>
            <Button
              kind="secondary"
              label={t('ai_models.try.choose')}
              onPress={onChooseModel}
              testID="ai-try-choose"
            />
            <Button
              kind="primary"
              label={t('ai_models.try.run')}
              isDisabled={model === undefined || sample === undefined || isBusy}
              isBusy={isBusy}
              onPress={() => void run()}
              testID="ai-try-run"
            />
          </View>
        </>
      )}
      {error !== undefined && (
        <Text color="danger" testID="ai-try-error">
          {error}
        </Text>
      )}
      {result && (
        <View style={styles.group} testID="ai-try-results">
          <Text variant="label" isHeading>
            {t('ai_models.try.results')}
          </Text>
          {result.current.model === result.tried.model && (
            <Text color="muted">{t('ai_models.try.same_model')}</Text>
          )}
          <View style={styles.columns}>
            <RunColumn
              title={t('ai_models.try.current')}
              task={task}
              run={result.current}
              testID="ai-try-current"
            />
            <RunColumn
              title={t('ai_models.try.tried')}
              task={task}
              run={result.tried}
              testID="ai-try-tried"
            />
          </View>
          {compared && (
            <Text color="muted" testID="ai-try-compared">
              {t(`ai_models.try.compare.${compared}`)}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

/** One side: the model, its answer or why it has none, and what the run cost and took. */
function RunColumn({
  title,
  task,
  run,
  testID,
}: {
  title: string;
  task: TaskConfig;
  run: TryRun;
  testID: string;
}) {
  const { t } = useI18n();
  const { format } = useReaderFormat();
  const cost = tryCostOf(run);
  const costLine =
    cost === undefined
      ? t('ai_models.try.cost_unknown')
      : t(run.cost_source === 'estimated' ? 'ai_models.try.cost_estimated' : 'ai_models.try.cost', {
          cost: format.money(cost, 'USD'),
          runs: TRY_COST_RUNS,
        });
  const facts = [costLine, t('ai_models.try.latency', { ms: run.latency_ms })];
  // A repair or a retry was paid for too: the cost above covers every request.
  if (run.requests > 1) facts.push(t('ai_models.try.requests', { count: run.requests }));
  if (run.input_tokens !== null && run.output_tokens !== null) {
    facts.push(t('ai_models.try.tokens', { input: run.input_tokens, output: run.output_tokens }));
  }
  return (
    <View style={styles.column} testID={testID}>
      <Text variant="label">{title}</Text>
      <Text variant="caption" color="muted">
        {shownId(task, run.model)}
      </Text>
      {run.status === 'done' ? (
        <Text isContent testID={`${testID}-text`}>
          {run.text ?? ''}
        </Text>
      ) : (
        <Badge
          tone="danger"
          icon="circle-alert"
          label={t('ai_models.try.failed', { code: run.error_code ?? 'E_INTERNAL' })}
        />
      )}
      <Text variant="caption" color="muted" testID={`${testID}-facts`}>
        {format.phrases(facts)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: SPACING.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  // Side by side where there is room, one above the other on a narrow phone.
  columns: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.lg },
  column: { flexGrow: 1, flexBasis: 220, minWidth: 0, gap: SPACING.xs },
});
