// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';
import { ERROR_CODES } from './errors.js';

/**
 * Every refusal of the API (RFC 9457, `application/problem+json`). Clients show a message for `code`; `title` is for
 * developers. Nothing in it repeats what was sent.
 */
export const problemSchema = z.object({
  type: z.literal('about:blank'),
  title: z.string().describe('The name of the HTTP status'),
  status: z.int().min(400).max(599),
  code: z.enum(ERROR_CODES),
  request_id: z.string().optional().describe('Finds the request in our logs'),
  fields: z
    .array(z.string())
    .optional()
    .describe('The parts of the request that are not valid, such as `patch.locale`'),
  step_up: z
    .object({
      level: z.union([z.literal(1), z.literal(2)]),
      methods: z.array(z.enum(['passkey', 'biometric', 'email_code', 'push_approve'])),
    })
    .optional()
    .describe(
      'Only with E_STEP_UP_REQUIRED: the level to prove and the ways this device can prove it now. Empty methods: none yet (Level 2 needs a passkey or a second signed-in device)',
    ),
  wipe: z
    .boolean()
    .optional()
    .describe(
      'Only with E_SESSION_REVOKED: true when the owner revoked this device, so the app deletes its local data; false when it only has to sign in again',
    ),
});

export type Problem = z.infer<typeof problemSchema>;
