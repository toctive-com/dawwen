// SPDX-License-Identifier: AGPL-3.0-only
// Settings → AI models (F0.9, T0.9-07; 03-ai §1.7): one row per AI task with its label, its main model, the layer its
// chain came from (code default, server or the owner's own) and a red mark when the run skips a model; a row opens the
// task's editor. Owner only and online only: the configuration is server-side and never synced.
import { RequestError } from '@dawwen/api-client';
import { errorText } from '@dawwen/i18n';
import { Badge, ListItem, SPACING, Text } from '@dawwen/ui';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSession } from '../../auth/provider';
import { useI18n } from '../../i18n';
import { useAiModelsApi } from '../ai-models/api';
import { TaskEditor } from '../ai-models/editor';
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

  // The section can render while the stored session is still read.
  const isSignedIn = session.status === 'signed_in';
  useEffect(() => {
    if (!isSignedIn) return;
    api.config().then(
      (list) => {
        setTasks(list);
        setError(undefined);
      },
      (failure: unknown) => {
        const code = codeOf(failure);
        setError(code === 'E_UNAVAILABLE' ? t('ai_models.needs_online') : errorText(i18n, code));
      },
    );
  }, [isSignedIn, api, i18n, t]);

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

  return (
    <View style={styles.section} testID="ai-models">
      <Text color="muted">{t('ai_models.intro')}</Text>
      {error !== undefined && (
        <Text color="danger" testID="ai-models-error">
          {error}
        </Text>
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
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: SPACING.md },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.xs },
});
