// SPDX-License-Identifier: AGPL-3.0-only
import { DestinationScreen } from '../../../../src/shell/screen';
import { TagsEntry } from '../../../../src/tags/tags-entry';
import { WorkspaceList } from '../../../../src/workspaces/workspace-list';

/** The management screen of workspaces (F4.1, T4.1-05), and below it the way to the tags (T4.2-09). */
export default function Workspaces() {
  return (
    <DestinationScreen id="workspaces">
      <WorkspaceList />
      <TagsEntry />
    </DestinationScreen>
  );
}
