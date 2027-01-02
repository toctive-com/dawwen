// SPDX-License-Identifier: AGPL-3.0-only
// The answer of `facts.sensitivity` (03-ai §1.2, E3 F3.6 Behavior 4a layer 2, prompt v1): whether one fact about a person
// is about health, religion or politics. `unsure` is a valid answer, and code reads it as sensitive (fail closed), as
// it reads a category named with `none` (`combineSensitivity` of core).
import { MODEL_SENSITIVITIES, SENSITIVE_CATEGORIES } from '@dawwen/core';
import { z } from 'zod';

export const factSensitivitySchema = z.object({
  sensitivity: z.enum(MODEL_SENSITIVITIES),
  /** Every category the fact touches; empty for `none`. */
  categories: z.array(z.enum(SENSITIVE_CATEGORIES)).max(SENSITIVE_CATEGORIES.length),
});

export type FactSensitivity = z.infer<typeof factSensitivitySchema>;
