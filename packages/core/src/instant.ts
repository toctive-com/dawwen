// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';

/**
 * A moment in the arguments of a command. It accepts any offset and gives the one text that every platform stores
 * (§3.4.2), so that the same moment is always equal. Only the years 0001 to 9999 in UTC: Postgres has no year 0 and
 * refuses `0000-…`, and `toISOString()` writes later years with a sign. An offset can move a moment over either edge.
 */
export const instantSchema = z.iso
  .datetime({ offset: true })
  .transform((text) => new Date(text).toISOString())
  .refine((text) => /^\d{4}-/.test(text) && !text.startsWith('0000-'), {
    message: 'Not between the years 0001 and 9999',
  });
