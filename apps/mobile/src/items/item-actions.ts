// SPDX-License-Identifier: AGPL-3.0-only
// The commands behind the header checkbox, the chips, the row menus and the keys (E4 F4.2 Behaviors 7 and 8). Every
// change is a command of packages/core run on the device, offline too, with its undo in the action log (02 §5.4); the
// undo toast, the "أخلّص الباقي؟" prompt and the haptic wrap `toggleDone` in T4.2-19.
import {
  applyTag,
  completeTask,
  type ItemPriority,
  type ItemStatus,
  removeTag,
  reopenTask,
  setParent,
  setPriority,
  setStatus,
} from '@dawwen/core';
import { useToast } from '@dawwen/ui';
import { useSyncClient } from '@dawwen/sync/client';
import { useMemo } from 'react';
import { useI18n } from '../i18n';
import { checkboxOf, type ItemFacts } from './item-model';

export interface ItemActions {
  /** The header checkbox: completes an open item, reopens a closed one. */
  toggleDone: (item: Pick<ItemFacts, 'id' | 'type' | 'status'>) => void;
  setStatus: (id: string, status: ItemStatus) => void;
  setPriority: (id: string, priority: ItemPriority | null) => void;
  addTag: (itemId: string, tagId: string) => void;
  removeTag: (linkId: string) => void;
  /** To the top level: the item leaves its parent. Choosing another parent is the picker's (T4.2-19). */
  leaveParent: (id: string) => void;
}

/**
 * The actions for the screens. Without a database (signed out, or while it opens) they do nothing. A refusal, such as a
 * step that the status machine does not allow after another device changed the item, changes nothing and says so.
 */
export function useItemActions(): ItemActions {
  const client = useSyncClient();
  const { show } = useToast();
  const { t } = useI18n();
  return useMemo(() => {
    const run = (write: (c: NonNullable<typeof client>) => Promise<unknown>) => {
      if (!client) return;
      write(client).catch(() => {
        show({ message: t('items.write_failed'), tone: 'danger' });
      });
    };
    return {
      toggleDone: (item) => {
        const checkbox = checkboxOf(item);
        if (!checkbox) return;
        run((c) =>
          checkbox.action === 'complete'
            ? c.write(completeTask, { id: item.id })
            : c.write(reopenTask, { id: item.id }),
        );
      },
      setStatus: (id, status) => {
        run((c) => c.write(setStatus, { id, status }));
      },
      setPriority: (id, priority) => {
        run((c) => c.write(setPriority, { id, priority }));
      },
      addTag: (itemId, tagId) => {
        run((c) => c.write(applyTag, { item_id: itemId, tag_id: tagId }));
      },
      removeTag: (linkId) => {
        run((c) => c.write(removeTag, { link_id: linkId }));
      },
      leaveParent: (id) => {
        run((c) => c.write(setParent, { id, parent_item_id: null }));
      },
    };
  }, [client, show, t]);
}
