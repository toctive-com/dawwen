// SPDX-License-Identifier: AGPL-3.0-only
// Browsers never lose the key of their database (database.ts keeps none), so they have nothing to tell
// (lost-edits.native.ts).
export function markLostEdits(_userId: string, _at: Date): void {}

export const lostEditsOf = (_userId: string): Date | undefined => undefined;

export function forgetLostEdits(_userId: string): void {}
