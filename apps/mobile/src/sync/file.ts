// SPDX-License-Identifier: AGPL-3.0-only

/** One database file per user, so that another account on the same device never sees these rows. */
export const fileOf = (userId: string) => `dawwen-${userId}.db`;
