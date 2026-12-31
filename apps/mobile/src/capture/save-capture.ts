// SPDX-License-Identifier: AGPL-3.0-only
// The writer of the quick-capture sheet (E1 F1.3, T1.3-04): Save issues the commands that `quickCaptureSave` of
// @dawwen/core plans, through the device's command queue, so it works offline and the server gets them in order
// (02-architecture §3.4). "افهمها": one `capture.create`. "ملاحظة بس": `tags.create` for each new `#tag`, then
// `items.create`, whose undo deletes the note.
import {
  createCapture,
  createIdGenerator,
  createItem,
  createTag,
  deleteItem,
  type PlainNoteScope,
  type QuickCaptureInput,
  quickCaptureSave,
} from '@dawwen/core';
import type { SyncClient } from '@dawwen/sync/client';

/** What a save leaves for the toast: an undo for a note. A capture is in the pipeline; Inbox shows and edits it. */
export interface SavedQuickCapture {
  undo?: () => Promise<unknown>;
}

/** Writes what the sheet holds. Throws the command's error when the device refuses it; then the text stays. */
export type SaveQuickCapture = (
  capture: QuickCaptureInput,
  client: Pick<SyncClient, 'write'>,
  scope: PlainNoteScope,
) => Promise<SavedQuickCapture | undefined>;

/** UUIDv7 of the device: phones have `crypto.getRandomValues` from web-crypto.native.ts. */
const newId = createIdGenerator({
  now: Date.now,
  randomBytes: (size) => globalThis.crypto.getRandomValues(new Uint8Array(size)),
});

export const saveQuickCapture: SaveQuickCapture = async (capture, client, scope) => {
  const save = quickCaptureSave(capture, scope, { now: new Date(), newId });
  if (save.kind === 'capture') {
    await client.write(createCapture, save.capture);
    return {};
  }
  // The tags first: the note names them, and the server may give a tag that another device made the same name (§3.4
  // rule 11). A note that fails after them leaves the tags, which the next save finds.
  for (const tag of save.createTags) await client.write(createTag, tag);
  await client.write(createItem, save.note);
  return { undo: () => client.write(deleteItem, { id: save.note.id }) };
};
