// SPDX-License-Identifier: AGPL-3.0-only
// The last eval result of each model for each task (03-ai §1.7, §6.6), which Settings shows next to the model.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { TASK_KEYS, type TaskKey } from './defaults.js';

export interface EvalScore {
  /** The composite score of 03-ai §6.4, 0 to 100. */
  score: number;
  /** Whether every hard floor of the task was met. */
  floorsMet: boolean;
  /** `YYYY-MM-DD`. */
  evaluatedAt: string;
}

/** Undefined: this model was never evaluated for this task. */
export type EvalScores = (task: TaskKey, model: string) => EvalScore | undefined;

const scoreSchema = z.strictObject({
  score: z.number().min(0).max(100),
  floorsMet: z.boolean(),
  evaluatedAt: z.iso.date(),
});

export const evalScoresFileSchema = z.strictObject({
  /** By task key, then by model id. */
  scores: z.partialRecord(z.enum(TASK_KEYS), z.record(z.string(), scoreSchema)),
});
export type EvalScoresFile = z.infer<typeof evalScoresFileSchema>;

export function evalScoresOf({ scores }: EvalScoresFile): EvalScores {
  return (task, model) => {
    const ofTask = Object.hasOwn(scores, task) ? scores[task] : undefined;
    return ofTask && Object.hasOwn(ofTask, model) ? ofTask[model] : undefined;
  };
}

/**
 * The scores of the release: `packages/ai/eval-scores.json`, written when an eval run is merged as the new baseline
 * (03-ai §6.5). A file that does not fit stops the start, like a wrong environment variable.
 */
export function readEvalScores(
  file = resolve(import.meta.dirname, '../../eval-scores.json'),
): EvalScores {
  return evalScoresOf(evalScoresFileSchema.parse(JSON.parse(readFileSync(file, 'utf8'))));
}
