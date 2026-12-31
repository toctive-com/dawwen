// SPDX-License-Identifier: AGPL-3.0-only
import { DestinationScreen } from '../../../../src/shell/screen';
import { WorkspaceList } from '../../../../src/workspaces/workspace-list';

/** The management screen of workspaces (F4.1, T4.1-05). */
export default function Workspaces() {
  return (
    <DestinationScreen id="workspaces">
      <WorkspaceList />
    </DestinationScreen>
  );
}
