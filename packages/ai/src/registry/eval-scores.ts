// SPDX-License-Identifier: AGPL-3.0-only
// The last eval result of each model for each task (03-ai §1.7). Written in the same PR that merges a new eval baseline
// (03-ai §6.5). Code, not a file read at run time, so every build carries it. Empty until the first baseline. Its form
// is `evalScoresFileSchema` of scores.ts, which checks it at start-up (and in the tests); no import of it here, so the
// two files do not depend on each other.
export const EVAL_SCORES: unknown = {
  scores: {},
};
