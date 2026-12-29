// SPDX-License-Identifier: AGPL-3.0-only
// The last eval result of each model for each task (03-ai §1.7, §6.6), which Settings shows next to the model.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { TASK_KEYS, type TaskKey } from './defaults.js';
import { EVAL_SCORES } from './eval-scores.js';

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
 * The scores of the release (`eval-scores.ts`), or of a JSON file of the same form. Scores that do not fit stop the start,
 * like a wrong environment variable.
 */
export function readEvalScores(file?: string): EvalScores {
  const data: unknown = file === undefined ? EVAL_SCORES : JSON.parse(readFileSync(file, 'utf8'));
  return evalScoresOf(evalScoresFileSchema.parse(data));
}
