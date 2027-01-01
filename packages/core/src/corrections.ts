// SPDX-License-Identifier: AGPL-3.0-only
// What a correction row may hold (02-architecture §2.6, E2 F2.8). The database checks the same (packages/db
// corrections.ts); a device has no constraints and checks these through DEVICE_ROWS (§3.4.2).

/** The longest `context_snippet`: the source span around the corrected value (F2.8 Behavior 1). */
export const CORRECTION_SNIPPET_MAX = 200;

/**
 * The item field a correction is about (`workspace`, `project`, `due`, …). The correction hook owns the list (F2.8
 * Behavior 1, T2.8-01); the database keeps only the form, so a new field needs no migration.
 */
export const CORRECTION_FIELD_PATTERN = '^[a-z][a-z0-9_]*$';
