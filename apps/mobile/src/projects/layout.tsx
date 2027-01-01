// SPDX-License-Identifier: AGPL-3.0-only
// A workspace's projects and the chosen one (E4 F4.2, T4.2-07; D-100): side by side from 600 px, with the list at the
// start, and one at a time on a phone. The list is the workspace's page `/w/:workspaceId`; the chosen project is its own
// route `/p/:projectId`, so Back, a link and turning the device work. On a project's page the list shows its workspace.
// `?view=calendar` shows the workspace's calendar instead (T4.5-09).
import { EmptyState, ListDetail, useTheme } from '@dawwen/ui';
import { Stack, useGlobalSearchParams, useLocalSearchParams, useSegments } from 'expo-router';
import { WorkspaceCalendar } from '../calendar/workspace-calendar-loader';
import { useI18n } from '../i18n';
import { ProjectList } from './project-list-loader';

export function ProjectsLayout() {
  const { colors } = useTheme();
  // From the route, not from the parameters alone: a project's page has no workspace in its path.
  const isChosen = useSegments().at(-1) === '[projectId]';
  const { workspaceId, projectId, view } = useGlobalSearchParams<{
    workspaceId?: string;
    projectId?: string;
    view?: string;
  }>();
  const stack = (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
  // The calendar view of the workspace (F4.5 Behavior 4, T4.5-09) takes the whole width: its days need the room. The
  // workspace's screen in the stack shows it, so that the stack, and with it `setParams`, stays.
  if (!isChosen && view === 'calendar') return stack;
  return (
    <ListDetail
      isChosen={isChosen}
      list={
        <ProjectList
          workspaceId={isChosen ? undefined : workspaceId}
          chosenProjectId={isChosen ? projectId : undefined}
        />
      }
      detail={stack}
    />
  );
}

/** The workspace's screen: the calendar with `?view=calendar`, else the place beside the list of projects. */
export function WorkspacePage() {
  const { workspaceId, view } = useLocalSearchParams<{ workspaceId?: string; view?: string }>();
  if (view === 'calendar' && workspaceId !== undefined) {
    return <WorkspaceCalendar workspaceId={workspaceId} />;
  }
  return <NothingChosen />;
}

/** Beside the list while no project is chosen. A phone shows only the list. */
export function NothingChosen() {
  const { t } = useI18n();
  return <EmptyState icon="layout-grid" title={t('projects.choose')} />;
}
