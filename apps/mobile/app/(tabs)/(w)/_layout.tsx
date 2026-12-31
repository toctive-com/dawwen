// SPDX-License-Identifier: AGPL-3.0-only
import { TabStack } from '../../../src/shell/tab-stack';

// The Workspaces tab holds /w, a workspace's page /w/:workspaceId and a project /p/:projectId (F4.1, F4.2), which keep
// their own paths. A link to any of them has the list of workspaces behind it.
export const unstable_settings = { anchor: 'w/index' };

export default TabStack;
