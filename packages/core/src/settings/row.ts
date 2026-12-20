// SPDX-License-Identifier: AGPL-3.0-only
import type { CommandContext } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Row } from '../commands/repo.js';

/** The user's own row. Locked, or a change that arrives at the same time would be lost in a merge. */
export async function lockSettings({
  session,
  find,
  lock,
}: Pick<CommandContext, 'session' | 'find' | 'lock'>): Promise<Row & { id: string }> {
  const [found] = await find('user_settings', { user_id: session.userId });
  const id = found?.['id'];
  const row = typeof id === 'string' ? await lock('user_settings', id) : undefined;
  if (typeof id !== 'string' || !row) throw new CommandError('E_NOT_FOUND', ['user_settings']);
  return { ...row, id };
}
