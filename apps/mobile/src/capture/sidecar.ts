// SPDX-License-Identifier: AGPL-3.0-only
// The sidecar manifest `captures/<capture_id>.json` (02-architecture §3.5 step 2). It is written when a recording
// starts and completed when it stops, next to the audio, so a capture survives a crash before its row exists and a
// capture made on a locked phone never opens the database. The startup reconciler (T1.2-05) turns it into
// `capture.create`. Its fields are those of the `/uploaded` capture manifest without `sha256` and `bytes`.
import { z } from 'zod';

/** `captures.source` (02-architecture §2.5). */
export const captureSourceSchema = z.enum([
  'app_voice',
  'app_text',
  'shortcut',
  'widget',
  'watch',
  'share',
  'desktop_hotkey',
  'car',
  'email',
  'whatsapp',
  'meeting',
  'agent_voice',
  'future_letter',
  'onboarding_test',
]);
export type CaptureSource = z.infer<typeof captureSourceSchema>;

/** `captures.kind` (02-architecture §2.5). */
export const captureContentKindSchema = z.enum(['audio', 'text', 'media', 'link']);

/** Whose words a part of the capture holds (02-architecture §3.5 step 4). */
export const partRoleSchema = z.enum(['self', 'external']);

export const sidecarSchema = z.strictObject({
  id: z.uuid(),
  source: captureSourceSchema,
  kind: captureContentKindSchema,
  workspace_hint_id: z.uuid().nullable(),
  recorded_at: z.iso.datetime({ offset: true }),
  /** `null` while recording; set when the recording stops. */
  duration_ms: z.number().int().nonnegative().nullable(),
  audio_mime: z.string().min(1),
  has_external: z.boolean(),
  part_roles: z.array(partRoleSchema),
});
export type Sidecar = z.infer<typeof sidecarSchema>;
