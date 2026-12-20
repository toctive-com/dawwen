// SPDX-License-Identifier: AGPL-3.0-only
import type { Json } from './repo.js';

/**
 * What older apps upload: one real example for every version that a command can still upgrade, and what it becomes. Copy
 * `args` from COMMAND_RUNS before you change the command. `pnpm check:commands` runs them.
 */
export interface OldUpload {
  name: string;
  v: number;
  args: Json;
  becomes: Json;
}

export const OLD_UPLOADS: readonly OldUpload[] = [];
