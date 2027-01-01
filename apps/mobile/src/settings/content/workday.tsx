// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Workday & energy (F0.9 "Workday & energy", D-097): the user's work week, `time_prefs.work_days` and
// `work_hours` (every day 09:00–21:00 by default), and the workspaces that keep their own, such as a restaurant's
// opening hours (`workspaces.work_days`/`work_hours`; NULL follows the user). Both use the shared control of F2.4
// (T2.4-10). Below them the hourly energy profile of F5.5, `planning_prefs.energy_profile` (T0.9-04).
import { updateWorkspace } from '@dawwen/core';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { SegmentedControl, SPACING, Text, useToast } from '@dawwen/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { EnergyEditor } from '../energy-editor';
import { useI18n } from '../../i18n';
import { Part, useSettingsWrite } from '../part';
import { refusalText } from '../refusal';
import { WorkWeekEditor } from '../work-week-editor';
import { workspaceWeekOf, type WorkWeekValue } from '../work-week-model';
import { groupOf } from './time-model';

interface WorkdayRow {
  time_prefs: string | null;
  planning_prefs: string | null;
}

export const WORKDAY_QUERY = 'SELECT time_prefs, planning_prefs FROM user_settings LIMIT 1';

export interface WorkspaceWeekRow {
  id: string;
  name: string;
  /** JSON text in SQLite; NULL follows the user's week. */
  work_days: unknown;
  work_hours: unknown;
}

/** The live businesses, in the user's order. The Personal workspace is the user's own week. */
export const WORKSPACE_WEEKS_QUERY =
  "SELECT id, name, work_days, work_hours FROM workspaces WHERE deleted_at IS NULL AND archived_at IS NULL AND kind <> 'personal' ORDER BY sort_key, id";

export function WorkdaySection() {
  const { t } = useI18n();
  const { data } = useQuery<WorkdayRow>(WORKDAY_QUERY);
  const row = data[0];
  const isReady = Boolean(useSyncClient()) && row !== undefined;
  const write = useSettingsWrite();
  const time = groupOf('time_prefs', row?.time_prefs);
  const mine: WorkWeekValue = { work_days: time.work_days, work_hours: time.work_hours };
  return (
    <View style={styles.section}>
      <Part title={t('work_week.mine_heading')} testID="workday-mine">
        <Text color="muted">{t('work_week.mine_hint')}</Text>
        {isReady ? (
          <WorkWeekEditor
            value={mine}
            weekStart={time.week_start}
            onSave={(value) => write({ group: 'time_prefs', patch: value })}
            testID="work-week"
          />
        ) : (
          <Text color="muted" testID="workday-waiting">
            {t('work_week.waiting')}
          </Text>
        )}
      </Part>
      {isReady && <WorkspaceWeeks mine={mine} weekStart={time.week_start} />}
      {isReady && (
        <Part title={t('energy.heading')} testID="workday-energy">
          <Text color="muted">{t('energy.hint')}</Text>
          <EnergyEditor
            value={groupOf('planning_prefs', row.planning_prefs).energy_profile}
            onSave={(energy_profile) =>
              write({ group: 'planning_prefs', patch: { energy_profile } })
            }
            testID="energy"
          />
        </Part>
      )}
    </View>
  );
}

function WorkspaceWeeks({ mine, weekStart }: { mine: WorkWeekValue; weekStart: number }) {
  const { t } = useI18n();
  const { data } = useQuery<WorkspaceWeekRow>(WORKSPACE_WEEKS_QUERY);
  return (
    <Part title={t('work_week.workspaces_heading')} testID="workday-workspaces">
      <Text color="muted">{t('work_week.workspaces_hint')}</Text>
      {data.length === 0 ? (
        <Text color="muted" testID="workday-workspaces-none">
          {t('work_week.workspaces_none')}
        </Text>
      ) : (
        data.map((workspace) => (
          <WorkspaceWeek
            key={workspace.id}
            workspace={workspace}
            mine={mine}
            weekStart={weekStart}
          />
        ))
      )}
    </Part>
  );
}

type Choice = 'mine' | 'own';

/**
 * One business: it follows the user's week or keeps its own. Choosing "its own" opens the control on a copy of the
 * user's week and writes nothing until it is saved; going back to the user's week clears the override at once.
 */
function WorkspaceWeek({
  workspace,
  mine,
  weekStart,
}: {
  workspace: WorkspaceWeekRow;
  mine: WorkWeekValue;
  weekStart: number;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useSyncClient();
  const toast = useToast();
  const own = workspaceWeekOf(workspace, mine);
  const [chosen, setChosen] = useState<Choice>();
  const stored: Choice = own ? 'own' : 'mine';
  if (chosen === stored) setChosen(undefined);
  const choice = chosen ?? stored;

  const update = async (patch: {
    work_days: number[] | null;
    work_hours: WorkWeekValue['work_hours'] | null;
  }) => {
    if (!client) return false;
    try {
      await client.write(updateWorkspace, { id: workspace.id, patch });
      return true;
    } catch (failure) {
      toast.show({ message: refusalText(i18n, failure), tone: 'danger' });
      return false;
    }
  };
  const choose = (next: Choice) => {
    setChosen(next);
    if (next === 'mine' && own) {
      void update({ work_days: null, work_hours: null }).then((isWritten) => {
        if (isWritten) {
          toast.show({
            message: t('work_week.follows_saved', { name: workspace.name }),
            tone: 'success',
          });
        } else {
          setChosen(undefined);
        }
      });
    }
  };
  const label = t('work_week.workspace_hours', { name: workspace.name });
  return (
    <View style={styles.workspace} testID={`workday-workspace-${workspace.id}`}>
      <Text variant="label" isContent>
        {workspace.name}
      </Text>
      <SegmentedControl
        label={label}
        options={[
          { value: 'mine', label: t('work_week.follows_mine') },
          { value: 'own', label: t('work_week.own') },
        ]}
        value={choice}
        onChange={choose}
        testID={`workday-workspace-${workspace.id}-choice`}
      />
      {choice === 'own' && (
        <WorkWeekEditor
          value={own ?? mine}
          weekStart={weekStart}
          onSave={(value) => update(value)}
          testID={`workday-workspace-${workspace.id}-week`}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: SPACING.xl },
  workspace: { alignSelf: 'stretch', gap: SPACING.sm, paddingVertical: SPACING.sm },
});
