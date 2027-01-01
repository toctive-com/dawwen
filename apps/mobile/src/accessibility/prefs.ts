// SPDX-License-Identifier: AGPL-3.0-only
// The accessibility and feedback choices of this device (E0 F0.9 Behavior "Accessibility & feedback", T0.9-14): text
// size, motion, contrast, haptics and earcons. They are per device, because a tablet on a desk and a phone in the hand
// need different ones, so they are kept on the device and never synced. Spoken confirmations are the exception: they
// are `capture_prefs.spoken_confirmations` of the account.
import { z } from 'zod';
import { readStoredPrefs, writeStoredPrefs } from './store';

/** The steps of the text size, on top of the font scale of the device. 1 is the size of the design. */
export const TEXT_SCALES = [1, 1.15, 1.3, 1.5] as const;
export type TextScale = (typeof TEXT_SCALES)[number];

/** `system` follows the device; `on` and `off` override it. */
const followSchema = z.enum(['system', 'on', 'off']);
export type Follow = z.infer<typeof followSchema>;

const prefsSchema = z.object({
  text_scale: z.literal(TEXT_SCALES).catch(1),
  /** Default: as the device says (F0.9). */
  reduced_motion: followSchema.catch('system'),
  high_contrast: followSchema.catch('system'),
  haptics: z.boolean().catch(true),
  /** Sounds for record start, stop and saved (F1.9 Behavior "Audio feedback"). */
  earcons: z.boolean().catch(true),
});

export type AccessibilityPrefs = z.infer<typeof prefsSchema>;

export const DEFAULT_PREFS: AccessibilityPrefs = Object.freeze({
  text_scale: 1,
  reduced_motion: 'system',
  high_contrast: 'system',
  haptics: true,
  earcons: true,
});

/** Never fails: a field that is missing or wrong takes its default, so a newer or broken file still opens the app. */
export function parsePrefs(text: string | null): AccessibilityPrefs {
  if (text === null) return DEFAULT_PREFS;
  try {
    const stored: unknown = JSON.parse(text);
    const fields = typeof stored === 'object' && stored !== null ? stored : {};
    return prefsSchema.parse({ ...DEFAULT_PREFS, ...fields });
  } catch {
    return DEFAULT_PREFS;
  }
}

export const readPrefs = (): AccessibilityPrefs => parsePrefs(readStoredPrefs());

export function writePrefs(prefs: AccessibilityPrefs): void {
  writeStoredPrefs(JSON.stringify(prefs));
}

/** The device's answer, unless the user overrode it. */
export const resolveFollow = (choice: Follow, device: boolean): boolean =>
  choice === 'system' ? device : choice === 'on';
