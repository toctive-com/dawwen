// SPDX-License-Identifier: AGPL-3.0-only
// Which icons turn around from right to left. The names are those of Lucide.
import type { Direction } from '@dawwen/i18n';

/**
 * Icons that point to where reading goes on or came from. All others stay: things such as a clock or a microphone,
 * marks such as ✓, lists with numbers or ✓ in them, play and the other buttons for sound, because time in a recording goes from left to right, and logos.
 */
export const MIRRORED_ICONS = [
  'arrow-left',
  'arrow-right',
  'arrow-left-to-line',
  'arrow-right-to-line',
  'chevron-left',
  'chevron-right',
  'chevrons-left',
  'chevrons-right',
  'corner-down-left',
  'corner-down-right',
  'forward',
  'indent-decrease',
  'indent-increase',
  'list',
  'log-in',
  'log-out',
  'move-left',
  'move-right',
  'panel-left',
  'panel-right',
  'redo',
  'redo-2',
  'reply',
  'reply-all',
  'send',
  'send-horizontal',
  'text-align-end',
  'text-align-start',
  'undo',
  'undo-2',
] as const;

const mirrored: ReadonlySet<string> = new Set(MIRRORED_ICONS);

/** `undefined` when the icon is drawn as it is. */
export function mirrorStyle(icon: string, direction: Direction) {
  return direction === 'rtl' && mirrored.has(icon)
    ? { transform: [{ scaleX: -1 as const }] }
    : undefined;
}
