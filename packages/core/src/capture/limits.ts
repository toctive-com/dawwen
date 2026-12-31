// SPDX-License-Identifier: AGPL-3.0-only
// The limits of a capture, shared by its commands, the rows of devices and the CHECKs of Postgres.

/** The longest text of a capture or of one of its parts: a long pasted conversation, not a book. */
export const CAPTURE_TEXT_MAX = 20_000;
/** Parts of one capture: the owner's note and what they forwarded (F1.6, F1.7). */
export const CAPTURE_PARTS_MAX = 10;
