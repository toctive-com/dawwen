// SPDX-License-Identifier: AGPL-3.0-only
import { useLocalSearchParams } from 'expo-router';
import { GroupManager } from '../../../../../src/projects/group-manager';

/** The project groups of a workspace (F4.2 Behavior 2, T4.2-09): create, rename, order, delete, and each project's. */
export default function Groups() {
  const { workspaceId } = useLocalSearchParams<{ workspaceId: string }>();
  return <GroupManager workspaceId={workspaceId} />;
}
