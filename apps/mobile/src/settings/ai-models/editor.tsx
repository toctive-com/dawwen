// SPDX-License-Identifier: AGPL-3.0-only
// One task of Settings → AI models (F0.9, T0.9-07; 03-ai §1.7): its chain with the layer each part came from, the main
// model and up to three fallbacks in order, the parameters within the task's budget, the read-only prompt version, and
// "Reset to default". A model without an eval result for the task is saved only after the owner confirms it (AC 3).
import { RequestError } from '@dawwen/api-client';
import { errorText } from '@dawwen/i18n';
import {
  Badge,
  Button,
  Dialog,
  IconButton,
  ListItem,
  SegmentedControl,
  SPACING,
  Text,
  TextField,
  useToast,
} from '@dawwen/ui';
import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../../i18n';
import { useReaderFormat } from '../../notifications/unread';
import { useAiModelsApi } from './api';
import {
  addFallback,
  type CatalogModel,
  changeOf,
  choosePrimary,
  type Draft,
  draftOf,
  isChanged,
  isVoiceTask,
  type Layer,
  latencyKey,
  MAX_FALLBACKS,
  type ModelState,
  modelsOfFields,
  moveFallback,
  parseNumber,
  REASONING_LEVELS,
  removeFallback,
  resetOf,
  scoresOf,
  setParams,
  shownId,
  type TaskConfig,
  taskKeyName,
  TEMPERATURE_MAX,
  unevaluatedOf,
} from './model';
import { EvalBadge, modelDetails, ModelPicker } from './picker';
import { TryModel } from './try-model';

const PICKER_TITLES = {
  primary: 'ai_models.choose_primary',
  fallback: 'ai_models.choose_fallback',
  try: 'ai_models.try.choose_title',
} as const;

const codeOf = (failure: unknown) =>
  failure instanceof RequestError ? failure.code : 'E_INTERNAL';

/** What the picker chooses for: a part of the chain, or the model of "Try this model" (T0.9-08). */
type Choosing = 'primary' | 'fallback' | 'try';

export function TaskEditor({
  task,
  onSaved,
  onBack,
}: {
  task: TaskConfig;
  onSaved: (task: TaskConfig) => void;
  onBack: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const api = useAiModelsApi();
  const toast = useToast();
  const { format } = useReaderFormat();
  const name = taskKeyName(task.task_key);
  const [draft, setDraft] = useState<Draft>(() => draftOf(task));
  const [temperatureText, setTemperatureText] = useState(
    () => task.params.value.temperature?.toString() ?? '',
  );
  const [maxTokensText, setMaxTokensText] = useState(
    () => task.params.value.max_tokens?.toString() ?? '',
  );
  const [models, setModels] = useState<CatalogModel[]>();
  const [modelsError, setModelsError] = useState<string>();
  const [choosing, setChoosing] = useState<Choosing>();
  const [tried, setTried] = useState<string>();
  const [asking, setAsking] = useState<string[]>();
  const [busy, setBusy] = useState<'save' | 'reset'>();
  const [error, setError] = useState<string>();

  const temperature = parseNumber(temperatureText);
  const isTemperatureBad =
    temperature !== undefined &&
    (Number.isNaN(temperature) || temperature < 0 || temperature > TEMPERATURE_MAX);
  const maxTokens = parseNumber(maxTokensText);
  const isMaxTokensBad =
    maxTokens !== undefined &&
    (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > task.max_output_tokens);

  const scores = scoresOf(task, models);
  const savedStates = new Map<string, ModelState>(
    [task.primary.model, ...task.fallbacks.models].map((state) => [state.model_id, state]),
  );
  const catalogOf = (id: string) => models?.find((model) => model.model_id === id);

  const openPicker = (what: Choosing) => {
    setChoosing(what);
    if (models !== undefined) return;
    setModelsError(undefined);
    api.models(task.task_key).then(setModels, (failure: unknown) => {
      setModelsError(errorText(i18n, codeOf(failure)));
    });
  };

  const save = async (confirmUnevaluated: boolean) => {
    setBusy('save');
    setError(undefined);
    const change = changeOf(task, draft, confirmUnevaluated);
    try {
      const saved = await api.change(change);
      setAsking(undefined);
      toast.show({ message: t('ai_models.saved'), tone: 'success' });
      onSaved(saved);
      setDraft(draftOf(saved));
    } catch (failure) {
      if (codeOf(failure) === 'E_MODEL_UNEVALUATED') {
        // The server knows better than the app: name the models it refused, by the fields of the request sent.
        const fields = failure instanceof RequestError ? failure.details.fields : undefined;
        setAsking(modelsOfFields(change, fields));
      } else {
        setAsking(undefined);
        setError(errorText(i18n, codeOf(failure)));
      }
    } finally {
      setBusy(undefined);
    }
  };

  const reset = async () => {
    setBusy('reset');
    setError(undefined);
    try {
      const saved = await api.change(resetOf(task));
      toast.show({ message: t('ai_models.reset_done'), tone: 'success' });
      onSaved(saved);
      setDraft(draftOf(saved));
      setTemperatureText(saved.params.value.temperature?.toString() ?? '');
      setMaxTokensText(saved.params.value.max_tokens?.toString() ?? '');
    } catch (failure) {
      setError(errorText(i18n, codeOf(failure)));
    } finally {
      setBusy(undefined);
    }
  };

  const onSave = () => {
    const unevaluated = unevaluatedOf(changeOf(task, draft, false), scores);
    if (unevaluated.length > 0) setAsking(unevaluated);
    else void save(false);
  };

  const layerBadge = (layer: Layer) => (
    <Badge tone={layer === 'tenant' ? 'accent' : 'neutral'} label={t(`ai_models.layer.${layer}`)} />
  );
  const partOf = (id: string): ReactNode => {
    const problem = savedStates.get(id)?.problem;
    return (
      <>
        <EvalBadge score={scores.get(id)} />
        {problem && (
          <Badge tone="danger" icon="circle-alert" label={t(`ai_models.problem.${problem}`)} />
        )}
      </>
    );
  };
  const detailsOf = (id: string) => {
    const model = catalogOf(id);
    return model ? modelDetails(i18n, format, model) : undefined;
  };

  const budget = task.budget_fallback;
  const budgetName = budget.model
    ? shownId(task, budget.model.model_id)
    : t(`ai_models.no_model.${budget.without_model ?? 'pause'}`);
  const canSave =
    isChanged(task, draft) && !isTemperatureBad && !isMaxTokensBad && busy === undefined;
  const isFull = draft.fallbacks.ids.length >= MAX_FALLBACKS;

  return (
    <View style={styles.editor} testID={`ai-task-editor-${task.task_key}`}>
      <Button kind="quiet" icon="arrow-left" label={t('ai_models.back')} onPress={onBack} />
      <View style={styles.texts}>
        <Text variant="title" isHeading>
          {t(`ai_models.task.${name}`)}
        </Text>
        <Text color="muted">{t(`ai_models.purpose.${name}`)}</Text>
        <Text variant="caption" color="muted" testID="ai-task-facts">
          {format.phrases([
            task.task_key,
            t('ai_models.prompt_version', { version: task.prompt_version }),
            t(`ai_models.latency.${latencyKey(task.latency)}`),
            t('ai_models.requires', {
              list: format.list(task.requires.map((one) => t(`ai_models.capability.${one}`))),
            }),
          ])}
        </Text>
      </View>

      <View style={styles.group}>
        <Text variant="heading" isHeading>
          {t('ai_models.chain_heading')}
        </Text>
        <Text color="muted">{t('ai_models.chain_hint')}</Text>
        <View role="list">
          <View role="listitem">
            <ListItem
              title={shownId(task, draft.primary.id)}
              subtitle={detailsOf(draft.primary.id) ?? t('ai_models.primary')}
              trailing={
                <View style={styles.badges}>
                  {layerBadge(draft.primary.isOwn ? 'tenant' : task.primary.layer)}
                  {partOf(draft.primary.id)}
                </View>
              }
              testID="ai-chain-primary"
            />
          </View>
          {draft.fallbacks.ids.map((id, index) => (
            <View role="listitem" key={id}>
              <ListItem
                title={shownId(task, id)}
                subtitle={detailsOf(id) ?? t('ai_models.fallback', { position: index + 1 })}
                trailing={
                  <View style={styles.badges}>
                    {layerBadge(draft.fallbacks.isOwn ? 'tenant' : task.fallbacks.layer)}
                    {partOf(id)}
                    <IconButton
                      icon="chevron-up"
                      label={t('ai_models.fallback_up', { model: id })}
                      isDisabled={index === 0}
                      onPress={() => {
                        setDraft((now) => moveFallback(now, index, -1));
                      }}
                      testID={`ai-fallback-up-${String(index)}`}
                    />
                    <IconButton
                      icon="chevron-down"
                      label={t('ai_models.fallback_down', { model: id })}
                      isDisabled={index === draft.fallbacks.ids.length - 1}
                      onPress={() => {
                        setDraft((now) => moveFallback(now, index, 1));
                      }}
                      testID={`ai-fallback-down-${String(index)}`}
                    />
                    <IconButton
                      icon="x"
                      label={t('ai_models.fallback_remove', { model: id })}
                      onPress={() => {
                        setDraft((now) => removeFallback(now, index));
                      }}
                      testID={`ai-fallback-remove-${String(index)}`}
                    />
                  </View>
                }
                testID="ai-chain-fallback"
              />
            </View>
          ))}
        </View>
        {draft.fallbacks.ids.length === 0 && (
          <Text color="muted">{t('ai_models.fallbacks_none')}</Text>
        )}
        <View style={styles.actions}>
          <Button
            kind="secondary"
            label={t('ai_models.change_primary')}
            onPress={() => {
              openPicker('primary');
            }}
            testID="ai-change-primary"
          />
          <Button
            kind="secondary"
            icon="plus"
            label={t('ai_models.add_fallback')}
            isDisabled={isFull}
            onPress={() => {
              openPicker('fallback');
            }}
            testID="ai-add-fallback"
          />
        </View>
        {isFull && <Text color="muted">{t('ai_models.fallbacks_full')}</Text>}
        <Text color="muted" testID="ai-budget-fallback">
          {t('ai_models.budget_fallback', { name: budgetName })}
        </Text>
        {isVoiceTask(task) && (
          <Text color="muted" testID="ai-tts-cost-rule">
            {t('speech.cost_rule')}
          </Text>
        )}
      </View>

      <View style={styles.group}>
        <Text variant="heading" isHeading>
          {t('ai_models.params_heading')}
        </Text>
        <View style={styles.badges}>
          {layerBadge(draft.params.isOwn ? 'tenant' : task.params.layer)}
        </View>
        <Text variant="label">{t('ai_models.reasoning')}</Text>
        <SegmentedControl
          label={t('ai_models.reasoning')}
          options={REASONING_LEVELS.map((value) => ({
            value,
            label: t(`ai_models.reasoning_level.${value}`),
          }))}
          value={draft.params.value.reasoning}
          onChange={(reasoning) => {
            setDraft((now) => setParams(now, { reasoning }));
          }}
          testID="ai-param-reasoning"
        />
        <TextField
          label={t('ai_models.temperature')}
          value={temperatureText}
          onChangeText={(text) => {
            setTemperatureText(text);
            const value = parseNumber(text);
            if (value === undefined || (value >= 0 && value <= TEMPERATURE_MAX))
              setDraft((now) => setParams(now, { temperature: value }));
          }}
          inputMode="decimal"
          hint={t('ai_models.temperature_hint')}
          error={isTemperatureBad ? t('ai_models.temperature_invalid') : undefined}
          testID="ai-param-temperature"
        />
        <TextField
          label={t('ai_models.max_tokens')}
          value={maxTokensText}
          onChangeText={(text) => {
            setMaxTokensText(text);
            const value = parseNumber(text);
            if (
              value === undefined ||
              (Number.isInteger(value) && value >= 1 && value <= task.max_output_tokens)
            )
              setDraft((now) => setParams(now, { max_tokens: value }));
          }}
          inputMode="numeric"
          hint={t('ai_models.max_tokens_hint', { max: task.max_output_tokens })}
          error={
            isMaxTokensBad
              ? t('ai_models.max_tokens_invalid', { max: task.max_output_tokens })
              : undefined
          }
          testID="ai-param-max-tokens"
        />
      </View>

      {error !== undefined && (
        <Text color="danger" testID="ai-task-error">
          {error}
        </Text>
      )}
      <View style={styles.actions}>
        <Button
          kind="primary"
          label={t('ai_models.save')}
          isDisabled={!canSave}
          isBusy={busy === 'save'}
          onPress={onSave}
          testID="ai-task-save"
        />
        {task.overridden && (
          <Button
            kind="secondary"
            icon="undo-2"
            label={t('ai_models.reset')}
            isDisabled={busy !== undefined}
            isBusy={busy === 'reset'}
            onPress={() => void reset()}
            testID="ai-task-reset"
          />
        )}
      </View>

      <TryModel
        task={task}
        // A main model picked but not saved yet is the one to try, until the owner picks another to try.
        model={
          tried ?? (draft.primary.id === task.primary.model.model_id ? undefined : draft.primary.id)
        }
        onChooseModel={() => {
          openPicker('try');
        }}
      />

      <ModelPicker
        task={task}
        title={t(PICKER_TITLES[choosing ?? 'primary'])}
        models={models}
        error={modelsError}
        hidden={choosing === 'fallback' ? [draft.primary.id, ...draft.fallbacks.ids] : []}
        isOpen={choosing !== undefined}
        onClose={() => {
          setChoosing(undefined);
        }}
        onChoose={(model) => {
          if (choosing === 'try') setTried(model.model_id);
          else
            setDraft((now) =>
              choosing === 'fallback'
                ? addFallback(now, model.model_id)
                : choosePrimary(now, model.model_id),
            );
          setChoosing(undefined);
        }}
      />
      <Dialog
        isOpen={asking !== undefined}
        onClose={() => {
          if (busy === undefined) setAsking(undefined);
        }}
        title={t('ai_models.unevaluated_title')}
        message={t('ai_models.unevaluated_body', {
          models: format.list((asking ?? []).map((id) => shownId(task, id))),
        })}
        actions={[
          {
            kind: 'secondary',
            label: t('ai_models.cancel'),
            isDisabled: busy !== undefined,
            onPress: () => {
              setAsking(undefined);
            },
            testID: 'ai-unevaluated-cancel',
          },
          {
            kind: 'primary',
            label: t('ai_models.unevaluated_confirm'),
            isBusy: busy === 'save',
            onPress: () => void save(true),
            testID: 'ai-unevaluated-confirm',
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { alignSelf: 'stretch', gap: SPACING.xl },
  texts: { gap: SPACING.xs },
  group: { gap: SPACING.md },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
});
