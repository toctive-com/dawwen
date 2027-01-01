// SPDX-License-Identifier: AGPL-3.0-only
// Runs a change of a management screen (tags, project groups: T4.2-09) through core commands on this device, offline
// too, and says what happened in a toast with an undo. The undo is the inverse commands of the change (02 §5.4), which
// the screen builds from what the command recorded on this device (`recordedChanges`) or from the values it changed:
// one press runs them all. A refusal says so, and nothing else happens.
import type { Change, Row } from '@dawwen/core';
import type { MessageKey } from '@dawwen/i18n';
import { useSyncClient } from '@dawwen/sync/client';
import { useToast } from '@dawwen/ui';
import { useState } from 'react';
import { useI18n } from '../i18n';

export type Client = NonNullable<ReturnType<typeof useSyncClient>>;

/** What a change leaves for its toast. */
export interface Done {
  message: string;
  /**
   * Puts back what the change did; none when there is nothing to undo. It may return what to say instead of
   * `undone`, such as that a part could not be put back.
   */
  undo?: (client: Client) => Promise<string | void>;
}

interface StoredChange {
  entity_type: string;
  entity_id: string;
  before: string | null;
  after: string;
}

const parseRow = (json: string | null): Row | null =>
  json === null ? null : (JSON.parse(json) as Row);

/**
 * The changes a command made on this device, in its order: what its undo takes back (02 §5.4). The device keeps them in
 * the local-only `local_action_log` until it forgets the command.
 */
export async function recordedChanges(client: Client, commandId: string): Promise<Change[]> {
  const rows = await client.db.getAll<StoredChange>(
    'SELECT entity_type, entity_id, before, after FROM local_action_log WHERE command_id = ? ORDER BY seq',
    [commandId],
  );
  return rows.map((row) => ({
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    before: parseRow(row.before),
    after: parseRow(row.after) ?? {},
  }));
}

export interface UndoableWords {
  failed: MessageKey;
  undo: MessageKey;
  undone: MessageKey;
  undoFailed: MessageKey;
}

/**
 * `run(change)` runs the change once at a time (`isBusy` meanwhile). It returns whether the change went through, so a
 * sheet closes only then.
 */
export function useUndoable(words: UndoableWords) {
  const client = useSyncClient();
  const toast = useToast();
  const { t } = useI18n();
  const [isBusy, setBusy] = useState(false);

  const undoWith = (undo: (client: Client) => Promise<string | void>) => () => {
    if (!client) return;
    undo(client).then(
      (instead) => {
        toast.show(
          typeof instead === 'string'
            ? { message: instead, tone: 'danger' }
            : { message: t(words.undone) },
        );
      },
      () => {
        toast.show({ message: t(words.undoFailed), tone: 'danger' });
      },
    );
  };

  const run = async (change: (client: Client) => Promise<Done>): Promise<boolean> => {
    if (!client || isBusy) return false;
    setBusy(true);
    try {
      const { message, undo } = await change(client);
      toast.show({
        message,
        tone: 'success',
        ...(undo && { actions: [{ label: t(words.undo), onPress: undoWith(undo) }] }),
      });
      return true;
    } catch {
      toast.show({ message: t(words.failed), tone: 'danger' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return { run, isBusy, client };
}
