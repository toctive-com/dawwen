// SPDX-License-Identifier: AGPL-3.0-only
// The capture commands that devices run offline (02-architecture §3.4, §3.5; E1 F1.1-F1.3). They write only what a
// device knows. The server-owned state of a capture (`upload_state`, `processing_state`, `provenance`, the failure,
// `device_id`) is the server's: `packages/db` (`commands/effects.ts`) sets it in the same transaction, and enqueues
// `capture.process`. So no device ever writes `upload_state` (F1.2-AC7).
import { z } from 'zod';
import { type CommandContext, defineCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Json, Row } from '../commands/repo.js';
import {
  type CaptureProvenance,
  type captureSourceSchema,
  capturePartRoleSchema,
} from '../enums.js';
import { deterministicId, idSchema } from '../ids.js';
import { instantSchema } from '../instant.js';
import { CAPTURE_PARTS_MAX, CAPTURE_TEXT_MAX } from './limits.js';

/** A recording is capped at 30 minutes in the app (F1.1); meetings are longer (F8.4). */
export const CAPTURE_DURATION_MAX_MS = 6 * 60 * 60 * 1000;
/** The languages a recognizer is asked for (F1.1 Data). */
export const captureLocaleSchema = z.enum(['ar-EG', 'en']);

/** The sources of a device. `email`, `whatsapp`, `meeting`, `agent_voice` and `future_letter` are the server's. */
export const DEVICE_CAPTURE_SOURCES = [
  'app_voice',
  'app_text',
  'shortcut',
  'widget',
  'watch',
  'share',
  'desktop_hotkey',
  'car',
  'onboarding_test',
] as const satisfies readonly z.infer<typeof captureSourceSchema>[];

const textSchema = z.string().trim().min(1).max(CAPTURE_TEXT_MAX);
const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
/** `audio/mp4`, `audio/webm;codecs=opus`. The sandbox checks the content; this only keeps the column sane. */
const audioMimeSchema = z
  .string()
  .max(100)
  .regex(/^audio\/[a-z0-9.+-]+(;[ -~]*)?$/);

/** One part of a two-part capture (02 §2.5 `parts`). Attachments and origins come with F1.6 and F1.7. */
const partSchema = z.strictObject({
  ix: z
    .int()
    .min(0)
    .max(CAPTURE_PARTS_MAX - 1),
  role: capturePartRoleSchema,
  text: textSchema,
});
export type CapturePart = z.infer<typeof partSchema>;

/**
 * Whose words a capture holds (02 §2.5, §9.3): `self` without an external part, `external` when every word is someone
 * else's, `mixed` when both are there. The server derives it; a device shows the same before the sync.
 */
export function captureProvenanceOf(
  rawText: string | null | undefined,
  parts: readonly { role: string }[] | null | undefined,
): CaptureProvenance {
  const external = (parts ?? []).some(({ role }) => role === 'external');
  if (!external) return 'self';
  const own = Boolean(rawText) || (parts ?? []).some(({ role }) => role === 'self');
  return own ? 'mixed' : 'external';
}

/** The columns of a capture that a device sets (F1.1 Data, F1.3 Data). The rest is the server's. */
const CLIENT_COLUMNS = [
  'source',
  'kind',
  'recorded_at',
  'duration_ms',
  'raw_text',
  'parts',
  'workspace_hint_id',
  'locale_hint',
  'audio_mime',
  'audio_sha256',
] as const;

const createArgs = z
  .strictObject({
    /** Made by the device before anything else, so the file, the row and the upload share it (§3.5). */
    id: idSchema,
    source: z.enum(DEVICE_CAPTURE_SOURCES),
    /** `media` and `link` captures come with their attachments (F1.3 M1 attach-only, F1.7). */
    kind: z.enum(['audio', 'text']),
    /** The device's clock: date phrases resolve against it (F2.4). */
    recorded_at: instantSchema,
    duration_ms: z.int().min(0).max(CAPTURE_DURATION_MAX_MS).optional(),
    /** The owner's own words, verbatim, Franco included (F1.3). */
    raw_text: textSchema.optional(),
    /** With the "external content" toggle the text is a part with `role='external'` instead (F1.3). */
    parts: z.array(partSchema).min(1).max(CAPTURE_PARTS_MAX).optional(),
    /** The workspace pill (F1.3) or the widget's workspace (F1.4). */
    workspace_hint_id: idSchema.nullable().optional(),
    locale_hint: captureLocaleSchema.optional(),
    audio_mime: audioMimeSchema.optional(),
    /** Of the whole file, streamed while it was written (T1.2-01). */
    audio_sha256: sha256Schema.optional(),
  })
  .superRefine((args, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: 'custom', path: [path], message });
    const ixs = (args.parts ?? []).map(({ ix }) => ix);
    if (ixs.some((ix, index) => ix !== index)) issue('parts', 'ix counts from 0 in order');
    if (args.kind === 'text') {
      if (args.raw_text === undefined && args.parts === undefined) {
        issue('raw_text', 'A text capture has text');
      }
      for (const field of ['duration_ms', 'audio_mime', 'audio_sha256'] as const) {
        if (args[field] !== undefined) issue(field, 'A text capture has no audio');
      }
    } else {
      // The words of a recording are its transcript, which the pipeline writes.
      if (args.raw_text !== undefined || args.parts !== undefined) {
        issue('raw_text', 'A recording has no typed text');
      }
      if (args.audio_mime === undefined) issue('audio_mime', 'A recording has a type');
    }
  });

/**
 * The hint of a workspace that was deleted, or that the server never got, is dropped: a capture is never refused for
 * it, because a refused capture would be a lost thought (F1.2).
 */
async function liveWorkspace(context: CommandContext, id: string | null | undefined) {
  if (!id) return null;
  const workspace = await context.get('workspaces', id);
  return workspace && workspace['deleted_at'] === null ? id : null;
}

export const createCapture = defineCommand({
  name: 'capture.create',
  v: 1,
  clientCallable: true,
  args: createArgs,
  touches: { captures: CLIENT_COLUMNS },
  run: async (context, { id, workspace_hint_id, parts, ...fields }) => {
    const row = {
      ...fields,
      ...(parts && { parts: parts as unknown as Json }),
      workspace_hint_id: await liveWorkspace(context, workspace_hint_id),
    };
    const existing = await context.lock('captures', id);
    if (!existing) {
      await context.insert('captures', { ...row, id });
      return;
    }
    // The same capture again: a retry with a new command id, or the row that the audio made first (`/uploaded`, §3.5
    // step 4). It merges by id; what the server decided about it stays.
    if (existing['kind'] !== row.kind) throw new CommandError('E_ALREADY_EXISTS', ['captures']);
    await context.update('captures', id, row);
  },
});

/** One request per capture and kind: the same on every device and on the server, so a repeated report is one row. */
export const captureRequestId = (tenantId: string, captureId: string, kind: string): string =>
  deterministicId(tenantId.toLowerCase(), 'capture_requests', captureId.toLowerCase(), kind);

/**
 * The startup reconciler found a `local_uploads` row whose file is gone (F1.2, §3.4 rule 12). The device records the
 * intent; the server marks the capture `failed`/`E_AUDIO_MISSING` and tells the owner, unless it holds the audio.
 */
export const reportAudioMissing = defineCommand({
  name: 'capture.reportAudioMissing',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ capture_id: idSchema }),
  touches: { capture_requests: ['capture_id', 'kind', 'command_id'] },
  run: async (context, { capture_id }) => {
    const { commandId } = context;
    if (commandId === undefined)
      throw new TypeError('capture.reportAudioMissing needs its command id');
    const capture: Row | undefined = await context.get('captures', capture_id);
    if (!capture) throw new CommandError('E_NOT_FOUND', ['captures']);
    const id = captureRequestId(context.session.tenantId, capture_id, 'audio_missing');
    // Reported already: the first report decided.
    if (await context.get('capture_requests', id)) return;
    await context.insert('capture_requests', {
      id,
      capture_id,
      kind: 'audio_missing',
      command_id: commandId,
    });
  },
});

/**
 * The report first: the security fuzz runs the commands in this order in one tenant, and the attacks on `capture.create`
 * leave captures of the attacker under ids that rows of the victim have in other tables (ids are global, so they are
 * free there). A report naming such an id afterwards would find the attacker's own capture, not leak the victim's.
 */
export const CAPTURE_COMMANDS = [reportAudioMissing, createCapture] as const;
