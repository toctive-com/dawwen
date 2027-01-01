// SPDX-License-Identifier: AGPL-3.0-only
// The choices of Settings → reply voice (E3 F3.3, T3.3-06): when the agent speaks, with which voice, and how fast. The
// values are `ai_prefs.agent_reply_voice`, `tts_voice` and `tts_speed` (02-architecture §2.14.2); every client offers
// the same choices from here and writes them with `settings.update`.

/**
 * The speeds offered, from the playback range of F3.3 Behavior 6 (0.8–1.5×). The group accepts 0.5–2, so a value
 * written elsewhere still reads; the picker shows the nearest step.
 */
export const REPLY_SPEEDS = [0.8, 0.9, 1, 1.1, 1.25, 1.5] as const;
export type ReplySpeed = (typeof REPLY_SPEEDS)[number];

/** The step of `REPLY_SPEEDS` nearest to a stored speed; the lower one on a tie. */
export function nearestReplySpeed(speed: number): ReplySpeed {
  let nearest: ReplySpeed = 1;
  let distance = Number.POSITIVE_INFINITY;
  for (const step of REPLY_SPEEDS) {
    const gap = Math.abs(step - speed);
    if (gap < distance) {
      nearest = step;
      distance = gap;
    }
  }
  return nearest;
}

/** A voice the user can pick, besides the default (`tts_voice` null: the voice the product uses now). */
export interface ReplyVoice {
  /** The id the `tts.speak` adapter takes, stored in `tts_voice`. */
  id: string;
  /** The name shown, the same in every language (voices are named, not translated). */
  name: string;
}

/**
 * The voices offered besides the default. Empty until the TTS bake-off (T3.3-90) picks the voices that read Egyptian
 * Arabic well: T3.3-07 adds them here with the winner adapter. Nobody has listened to the seed model's voices yet
 * (03-ai §1.2 `tts.speak`), so none is offered before then.
 */
export const REPLY_VOICES: readonly ReplyVoice[] = Object.freeze([]);

/**
 * The voices to offer: the listed ones, and the stored one when it is not listed (written by another client of a
 * later build, or dropped from the list), so the picker shows what is chosen and the user can go back to the default.
 */
export function replyVoicesOf(
  stored: string | null,
  voices: readonly ReplyVoice[] = REPLY_VOICES,
): readonly ReplyVoice[] {
  if (stored === null || voices.some(({ id }) => id === stored)) return voices;
  return [...voices, { id: stored, name: stored }];
}
