// SPDX-License-Identifier: AGPL-3.0-only
// The answer of `route.workspace` (03-ai §1.2, prompt v1). Handles only: the model never sees or writes a UUID (§5.3 rule 1).
import { z } from 'zod';

export const WORKSPACE_HANDLE = /^W\d{1,3}$/;
export const PROJECT_HANDLE = /^J\d{1,3}$/;

export const routeResultSchema = z.object({
  workspace: z.string().regex(WORKSPACE_HANDLE),
  project: z.string().regex(PROJECT_HANDLE).nullable(),
  confidence: z.number().min(0).max(1),
  /** Egyptian Arabic, for the explanation (F2.7). */
  reason: z.string().max(120),
});

export type RouteResult = z.infer<typeof routeResultSchema>;
