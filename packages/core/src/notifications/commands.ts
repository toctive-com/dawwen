// SPDX-License-Identifier: AGPL-3.0-only
// The commands of the notification inbox (E4 F4.3 Behavior 8, T4.3-09). The server writes notifications; a device changes
// only `read_at` and `status` (read, dismissed), through these commands, which run offline (02 §3.4.1). Reading or
// dismissing on one device syncs to the others, which then clear their badge and delivered notifications (Behavior 6a).
// `notification.feedback` comes with F3.7.
import { z } from 'zod';
import { type CommandContext, defineCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Row } from '../commands/repo.js';

/** More than 30 days of notifications at the daily push budget (D-044): "mark all read" sends its ids in one command. */
export const NOTIFICATIONS_READ_MAX = 500;

const idSchema = z.uuid().transform((id) => id.toLowerCase());

/**
 * A notification of the session's user, locked for the rest of the command. Another user's is as unknown as a missing
 * one: notifications belong to one user (02 §2.13, bucket `user`), also within a tenant.
 */
async function ownNotification(context: CommandContext, id: string): Promise<Row> {
  const row = await context.lock('notifications', id);
  if (!row || row['user_id'] !== context.session.userId) {
    throw new CommandError('E_NOT_FOUND', ['notifications']);
  }
  return row;
}

/**
 * Marks notifications read: one tapped in the inbox, or all of them ("mark all read"). One already read keeps its first
 * moment, and a dismissed one stays dismissed. There is no undo: a read notification is still in the inbox.
 */
export const readNotifications = defineCommand({
  name: 'notification.read',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ ids: z.array(idSchema).min(1).max(NOTIFICATIONS_READ_MAX) }),
  touches: { notifications: ['read_at', 'status'] },
  run: async (context, { ids }) => {
    // In the order of their ids, so that the device and the server write the same changes in the same order.
    for (const id of [...new Set(ids)].sort()) {
      const row = await ownNotification(context, id);
      if (row['read_at'] !== null) continue;
      await context.update('notifications', id, {
        read_at: context.now,
        ...(row['status'] === 'dismissed' ? {} : { status: 'read' }),
      });
    }
  },
});

/**
 * Dismisses a notification: it leaves the inbox and the badge, and the other devices take it away too (Behavior 6a).
 * It counts as read, so a dismissed notification never comes back as unread.
 */
export const dismissNotification = defineCommand({
  name: 'notification.dismiss',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema }),
  touches: { notifications: ['read_at', 'status'] },
  run: async (context, { id }) => {
    const row = await ownNotification(context, id);
    if (row['status'] === 'dismissed') return;
    await context.update('notifications', id, {
      status: 'dismissed',
      ...(row['read_at'] === null ? { read_at: context.now } : {}),
    });
  },
});

export const NOTIFICATION_COMMANDS = [readNotifications, dismissNotification] as const;
