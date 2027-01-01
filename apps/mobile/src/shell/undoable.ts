// SPDX-License-Identifier: AGPL-3.0-only
// Runs a change of a management screen (tags, project groups: T4.2-09) through core commands on this device, offline
// too, and says what happened in a toast with an undo. The undo is the inverse commands of the change, which the screen
// plans from the rows it had before (02 §5.4): one press runs them all. A refusal says so, and nothing else happens.
import type { MessageKey } from '@dawwen/i18n';
import { useSyncClient } from '@dawwen/sync/client';
import { useToast } from '@dawwen/ui';
import { useState } from 'react';
import { useI18n } from '../i18n';

export type Client = NonNullable<ReturnType<typeof useSyncClient>>;

/** What a change leaves for its toast. */
export interface Done {
  message: string;
  /** Puts back what the change did; none when there is nothing to undo. */
  undo?: (client: Client) => Promise<void>;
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

  const undoWith = (undo: (client: Client) => Promise<void>) => () => {
    if (!client) return;
    undo(client).then(
      () => {
        toast.show({ message: t(words.undone) });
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
