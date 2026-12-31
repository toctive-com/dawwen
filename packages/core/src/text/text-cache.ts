// SPDX-License-Identifier: AGPL-3.0-only
// A bounded cache for the folds of words and names. Names repeat their words (حسن، محمد، علي), and the autocomplete index
// is built again from mostly the same names whenever a row changes, so the folds are kept; the bound keeps a long
// session's memory flat.

/** Texts kept in each generation of a cache, unless it says otherwise. */
export const TEXT_CACHE_LIMIT = 4096;

/**
 * `fn` with its results kept by text (never `undefined` or `null`). `fn` must be pure and callers must not change a result: every call with the same
 * text returns the same value. Two generations: when the newer one holds `limit` texts it becomes the older one and the
 * oldest is dropped, and a text found in the older one moves back to the newer. A text used again stays, however many
 * texts are seen once (the numbers and one-off names of a long list); at most `2 × limit` are kept.
 */
export function cachedByText<R extends NonNullable<unknown>>(
  fn: (text: string) => R,
  limit = TEXT_CACHE_LIMIT,
): (text: string) => R {
  let recent = new Map<string, R>();
  let older = new Map<string, R>();
  return (text) => {
    const kept = recent.get(text);
    if (kept !== undefined) return kept;
    const result = older.get(text) ?? fn(text);
    if (recent.size >= limit) {
      older = recent;
      recent = new Map();
    }
    recent.set(text, result);
    return result;
  };
}
