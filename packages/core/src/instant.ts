// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';

/**
 * A moment in the arguments of a command. It accepts any offset and gives the one text that every platform stores
 * (§3.4.2), so that the same moment is always equal.
 */
export const instantSchema = z.iso
  .datetime({ offset: true })
  .transform((text) => new Date(text).toISOString());
