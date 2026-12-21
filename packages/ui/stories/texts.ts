// SPDX-License-Identifier: AGPL-3.0-only
import { useDirection } from '../src/index.js';

/** Stories show one language at a time; the toolbar changes it. */
export function useTexts<T>(texts: { ar: T; en: T }): T {
  return useDirection() === 'rtl' ? texts.ar : texts.en;
}

export const nothing = () => undefined;

/** What a user writes does not follow the language of the interface. */
export const NOTES = [
  'كلّم المورد بكرة الصبح',
  'Call the supplier about invoice 1500',
  'اجتماع مع Ahmed الساعة 3:30',
] as const;
