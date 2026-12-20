// SPDX-License-Identifier: AGPL-3.0-only
// Switches for unfinished features, so that they can be merged without being visible (06-quality §7).
import { z } from 'zod';

/**
 * Each one is off until somebody turns it on for a tenant. Add a feature here before its first part is merged, and
 * remove it at the latest one milestone after the feature is done: then it is always on.
 */
export const featureFlagSchema = z.enum([
  // What the AI extracts (03-ai §5).
  'extract.energy',
  'extract.facts',
  'extract.time_logs',
  'extract.habit_logs',
  'extract.image',
]);
export type FeatureFlag = z.infer<typeof featureFlagSchema>;
