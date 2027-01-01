// SPDX-License-Identifier: AGPL-3.0-only
import { useLocalSearchParams } from 'expo-router';
import { ProjectPage } from '../../../../../src/projects/project-page';

/** A project (F4.2 Behavior 1): its status, progress, "ليه؟" line and items. */
export default function Project() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  return <ProjectPage projectId={projectId} />;
}
