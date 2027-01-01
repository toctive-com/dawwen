// SPDX-License-Identifier: AGPL-3.0-only
// The calendar view of a workspace's page, `/w/:workspaceId?view=calendar&calendar=week&day=2027-01-02` (E4 F4.7 route
// map; F4.5 Behavior 4). The view and the day are in the link, so Back, a reload and a shared link keep them.
import { parseIsoDate } from '@dawwen/core/zone';
import type { Day } from '@dawwen/i18n';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { Button } from '@dawwen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { ScreenBar } from '../shell/screen';
import { WORKSPACES_QUERY, type WorkspaceRow } from '../workspaces/workspace-list';
import { CalendarScreen } from './calendar-screen';
import { DEFAULT_CALENDAR_VIEW, isCalendarView } from './model';

/** A `day` of the link that is a real day, or none. */
export const dayOfParam = (value: string | undefined): Day | undefined =>
  value !== undefined && parseIsoDate(value) !== null ? (value as Day) : undefined;

const goToWorkspaces = () => {
  router.dismissTo('/w');
};

export function WorkspaceCalendar({ workspaceId }: { workspaceId: string }) {
  const { t } = useI18n();
  const { calendar, day } = useLocalSearchParams<{ calendar?: string; day?: string }>();
  const view = isCalendarView(calendar) ? calendar : DEFAULT_CALENDAR_VIEW;
  const client = useSyncClient();
  const workspaces = useQuery<WorkspaceRow>(WORKSPACES_QUERY);
  const name = workspaces.data.find((row) => row.id === workspaceId)?.name;
  return (
    <View style={styles.screen} testID="workspace-calendar">
      <ScreenBar
        title={name ?? t('calendar.open')}
        onBack={goToWorkspaces}
        actions={
          <Button
            kind="quiet"
            icon="layout-grid"
            label={t('calendar.projects')}
            onPress={() => {
              router.setParams({ view: undefined, calendar: undefined, day: undefined });
            }}
            testID="calendar-projects"
          />
        }
      />
      {client && (
        <CalendarScreen
          workspaceId={workspaceId}
          view={view}
          anchor={dayOfParam(day)}
          onChangeView={(next) => {
            router.setParams({ calendar: next });
          }}
          onChangeAnchor={(next) => {
            router.setParams({ day: next });
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
});
