// SPDX-License-Identifier: AGPL-3.0-only
import { TabStack } from '../../../src/shell/tab-stack';

// A link to /people or /settings has أنا behind it, so Back returns to the hub (Behavior 2).
export const unstable_settings = { anchor: 'me' };

export default TabStack;
