// SPDX-License-Identifier: AGPL-3.0-only
// The runs of the capture commands for COMMAND_RUNS (T1.2-07): what every Repo must change for them, the memory one,
// SQLite on devices and Postgres. What the server adds (the stored state, the job, the decision of a report) is
// `packages/db` (`commands/effects.ts`), tested in `capture-effects.integration.test.ts`.
import type { Row } from '../commands/repo.js';

// The shape of `commands/contract.ts`, written out: that file imports this one.
type Run =
  | { name: string; given: string; row: Row & { id: string } }
  | { name: string; command?: string; args: Row; after?: Row[] };

/** Fixed ids, because the runs are recorded for old clients. */
const CAPTURES = {
  capture: (n: number) => `01900000-0000-7000-8000-00000000d1${n.toString(16).padStart(2, '0')}`,
  workspace: (n: number) => `01900000-0000-7000-8000-00000000d2${n.toString(16).padStart(2, '0')}`,
};

const SHA256 = 'a'.repeat(64);

/** The id of the command envelope that the runs give every command (`CommandContext.commandId`). */
export const CONTRACT_COMMAND_ID = '01900000-0000-7000-8000-00000000d300';

/** For every capture command, given the `now` of the runs. */
export const captureRuns = (moment: string): Readonly<Record<string, readonly Run[]>> => {
  const untyped = { source: 'app_text', kind: 'text', recorded_at: moment, locale_hint: 'ar-EG' };
  const typed = {
    ...untyped,
    raw_text: 'ana lazem a3mel follow up m3 7assan 3ala el invoice #مورّدين !1',
  };
  const shared = [{ ix: 0, role: 'external', text: 'ابعتلي الفاتورة النهارده' }];
  const recording = {
    source: 'app_voice',
    kind: 'audio',
    recorded_at: moment,
    duration_ms: 4200,
    audio_mime: 'audio/mp4',
    audio_sha256: SHA256,
  };
  return {
    'capture.create': [
      {
        name: 'saves a typed capture verbatim, Franco included',
        // Upper case, as some platforms write a UUID: the row takes it in lower case.
        args: { id: CAPTURES.capture(1).toUpperCase(), ...typed },
        after: [{ ...typed, workspace_hint_id: null }],
      },
      {
        name: 'merges the same capture again by its id, and changes nothing',
        args: { id: CAPTURES.capture(1), ...typed },
        after: [],
      },
      {
        name: 'keeps someone else’s text as an external part',
        args: { id: CAPTURES.capture(2), ...untyped, parts: shared },
        after: [{ ...untyped, parts: shared, workspace_hint_id: null }],
      },
      {
        name: 'starts from a workspace',
        command: 'workspace.create',
        args: { id: CAPTURES.workspace(1), name: 'محل الألوميتال', sort_key: 'd1' },
        after: [{ name: 'محل الألوميتال', sort_key: 'd1', kind: 'business' }],
      },
      {
        name: 'keeps the workspace of the pill',
        args: { id: CAPTURES.capture(3), ...typed, workspace_hint_id: CAPTURES.workspace(1) },
        after: [{ ...typed, workspace_hint_id: CAPTURES.workspace(1) }],
      },
      {
        name: 'drops the hint of a workspace it does not know, and keeps the capture',
        args: { id: CAPTURES.capture(4), ...typed, workspace_hint_id: CAPTURES.workspace(2) },
        after: [{ ...typed, workspace_hint_id: null }],
      },
      {
        name: 'saves a recording with its type and checksum',
        args: { id: CAPTURES.capture(5), ...recording },
        after: [{ ...recording, workspace_hint_id: null }],
      },
      {
        name: 'refuses a text capture without text',
        args: { id: CAPTURES.capture(6), ...untyped },
      },
      {
        name: 'refuses typed text on a recording',
        args: { id: CAPTURES.capture(6), ...recording, raw_text: 'كلام' },
      },
      {
        name: 'refuses parts out of order',
        args: {
          id: CAPTURES.capture(6),
          ...typed,
          parts: [{ ix: 1, role: 'self', text: 'أنا' }],
        },
      },
      {
        name: 'refuses a state of the server',
        args: { id: CAPTURES.capture(6), ...typed, upload_state: 'stored' },
      },
      {
        name: 'refuses a source of the server',
        args: { id: CAPTURES.capture(6), ...typed, source: 'whatsapp' },
      },
    ],
    'capture.reportAudioMissing': [
      {
        name: 'starts from a recording',
        command: 'capture.create',
        args: { id: CAPTURES.capture(7), ...recording },
        after: [{ ...recording, workspace_hint_id: null }],
      },
      {
        name: 'records the intent against the capture',
        args: { capture_id: CAPTURES.capture(7).toUpperCase() },
        after: [
          {
            capture_id: CAPTURES.capture(7),
            kind: 'audio_missing',
            command_id: CONTRACT_COMMAND_ID,
          },
        ],
      },
      {
        name: 'records it once',
        args: { capture_id: CAPTURES.capture(7) },
        after: [],
      },
      { name: 'refuses an id that is no uuid', args: { capture_id: 'file-7' } },
    ],
  };
};
