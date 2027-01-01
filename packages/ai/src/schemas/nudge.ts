// SPDX-License-Identifier: AGPL-3.0-only
// The answer of `nudge.compose` (03-ai §1.2, E3 F3.7 Behavior 4, prompt v1): one short nudge. The deep link behind the
// button is chosen by code from the trigger (T3.7-06); the model only words its label.
import { z } from 'zod';

/** Title and body together, as the owner reads them in a push (F3.7 Behavior 4). */
export const NUDGE_MAX_CHARS = 140;
export const NUDGE_MAX_TITLE = 60;
export const NUDGE_MAX_CTA = 24;

export const nudgeComposeResultSchema = z.object({
  /** The first line of the push. */
  title: z.string().min(1).max(NUDGE_MAX_TITLE),
  /** One concrete fact and one action; with the title at most `NUDGE_MAX_CHARS`. */
  body: z.string().min(1).max(NUDGE_MAX_CHARS),
  /** The label of the primary button, a noun such as «فتح المهمة». */
  cta: z.string().min(1).max(NUDGE_MAX_CTA),
});

export type NudgeComposeResult = z.infer<typeof nudgeComposeResultSchema>;
