// SPDX-License-Identifier: AGPL-3.0-only
// Settings → AI models (F0.9, T0.9-07; 03-ai §1.7): one row per AI task with its label, its main model, the layer its
// chain came from (code default, server or the owner's own) and a red mark when the run skips a model; a row opens the
// task's editor. The speech providers (T0.9-09) follow the rows. Owner only and online only: the configuration is
// server-side and never synced.
import { RequestError } from '@dawwen/api-client';
import { errorText } from '@dawwen/i18n';
import { Badge, Button, ListItem, Skeleton, SPACING, Text } from '@dawwen/ui';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSession } from '../../auth/provider';
import { useI18n } from '../../i18n';
import { useAiModelsApi } from '../ai-models/api';
import { TaskEditor } from '../ai-models/editor';
import { SpeechProvidersSection } from './speech';
import {
  layerOf,
  problemOf,
  shownId,
  type TaskConfig,
  type TaskKey,
  taskKeyName,
} from '../ai-models/model';

const codeOf = (failure: unknown) =>
  failure instanceof RequestError ? failure.code : 'E_INTERNAL';

export function AiModelsSection() {
  const i18n = useI18n();
  const { t } = i18n;
  const api = useAiModelsApi();
  const session = useSession();
  const [tasks, setTasks] = useState<TaskConfig[]>();
  const [error, setError] = useState<string>();
  const [chosen, setChosen] = useState<TaskKey>();

  const [isLoading, setLoading] = useState(false);

  /** Sets state only once the answer is in, so the first load can start from an effect. */
  const fetchTasks = useCallback(() => {
    void api
      .config()
      .then(
        (list) => {
          setTasks(list);
          setError(undefined);
        },
        (failure: unknown) => {
          const code = codeOf(failure);
          setError(code === 'E_UNAVAILABLE' ? t('ai_models.needs_online') : errorText(i18n, code));
        },
      )
      .finally(() => {
        setLoading(false);
      });
  }, [api, i18n, t]);

  const retry = () => {
    setLoading(true);
    setError(undefined);
    fetchTasks();
  };

  // The section can render while the stored session is still read.
  const isSignedIn = session.status === 'signed_in';
  useEffect(() => {
    if (isSignedIn) fetchTasks();
  }, [isSignedIn, fetchTasks]);

  const task = tasks?.find(({ task_key }) => task_key === chosen);
  if (task)
    return (
      <TaskEditor
        // A new task starts with a new draft.
        key={task.task_key}
        task={task}
        onSaved={(saved) => {
          setTasks((list) => list?.map((one) => (one.task_key === saved.task_key ? saved : one)));
        }}
        onBack={() => {
          setChosen(undefined);
        }}
      />
    );

  // The model tasks first, then the speech providers of T0.9-09 in the same section.
  return (
    <View style={styles.whole}>
      <View style={styles.section} testID="ai-models">
        <Text color="muted">{t('ai_models.intro')}</Text>
        {tasks === undefined && error === undefined && (
          <View style={styles.loading} testID="ai-models-loading">
            <Text color="muted">{t('ai_models.loading')}</Text>
            <Skeleton height={48} />
            <Skeleton height={48} />
            <Skeleton height={48} />
          </View>
        )}
        {error !== undefined && (
          <View style={styles.failed}>
            <Text color="danger" testID="ai-models-error">
              {error}
            </Text>
            <Button
              kind="secondary"
              label={t('ai_models.retry')}
              isBusy={isLoading}
              onPress={retry}
              testID="ai-models-retry"
            />
          </View>
        )}
        {tasks !== undefined && (
          <>
            <Text variant="heading" isHeading>
              {t('ai_models.tasks_heading')}
            </Text>
            <View role="list" testID="ai-tasks">
              {tasks.map((one) => {
                const layer = layerOf(one);
                const problem = problemOf(one);
                return (
                  <View role="listitem" key={one.task_key}>
                    <ListItem
                      title={t(`ai_models.task.${taskKeyName(one.task_key)}`)}
                      subtitle={shownId(one, one.primary.model.model_id)}
                      onPress={() => {
                        setChosen(one.task_key);
                      }}
                      trailing={
                        <View style={styles.badges}>
                          <Badge
                            tone={layer === 'tenant' ? 'accent' : 'neutral'}
                            label={t(`ai_models.layer.${layer}`)}
                          />
                          {problem && (
                            <Badge
                              tone="danger"
                              icon="circle-alert"
                              label={t(`ai_models.problem.${problem}`)}
                            />
                          )}
                        </View>
                      }
                      testID={`ai-task-${one.task_key}`}
                    />
                  </View>
                );
              })}
            </View>
          </>
        )}
      </View>
      <SpeechProvidersSection />
    </View>
  );
}

const styles = StyleSheet.create({
  whole: { alignSelf: 'stretch', gap: SPACING.xxl },
  section: { alignSelf: 'stretch', gap: SPACING.md },
  loading: { gap: SPACING.sm },
  failed: { gap: SPACING.md, alignItems: 'flex-start' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.xs },
});
