// SPDX-License-Identifier: AGPL-3.0-only
import { DestinationScreen } from '../../../../src/shell/screen';
import { WorkspaceList } from '../../../../src/workspaces/workspace-list';

/** Until the management screens of T4.1-05: the workspaces of the tenant as they arrived through sync. */
export default function Workspaces() {
  return (
    <DestinationScreen id="workspaces">
      <WorkspaceList />
    </DestinationScreen>
  );
}
