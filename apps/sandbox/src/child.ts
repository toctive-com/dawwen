// SPDX-License-Identifier: AGPL-3.0-only
// Runs one image or mail job in a process of its own, so the wall clock can kill it like ffmpeg: sharp and the MIME
// parser run inside Node and could not be stopped otherwise. Started by `spool.ts` only.
//
//   node dist/child.js '<{"request": …, "paths": …}>'   → one line of JSON on stdout: a `ChildAnswer`
import { sandboxRequestSchema } from '@dawwen/core';
import { z } from 'zod';
import { reencodeImage } from './image.js';
import { parseMail } from './mime.js';
import { type Done, Rejection } from './outcome.js';

export const childInputSchema = z.strictObject({
  request: sandboxRequestSchema,
  paths: z.strictObject({ input: z.string(), outDir: z.string(), workDir: z.string() }),
});
export type ChildInput = z.infer<typeof childInputSchema>;

export type ChildAnswer = { done: Done } | { rejected: Rejection['reason'] };

export async function runChild(input: ChildInput): Promise<ChildAnswer> {
  const { request, paths } = input;
  try {
    switch (request.op) {
      case 'image.reencode':
        return { done: await reencodeImage(request, paths) };
      case 'mime.parse':
        return { done: await parseMail(request, paths) };
      case 'audio.normalize':
        // ffmpeg is a process already.
        return { rejected: 'invalid_request' };
    }
  } catch (error) {
    if (error instanceof Rejection) return { rejected: error.reason };
    return { rejected: 'decode_failed' };
  }
}

/* v8 ignore start: the entry point, run as a process by the integration tests */
if (process.argv[1]?.endsWith('child.js')) {
  const answer = await runChild(childInputSchema.parse(JSON.parse(process.argv[2] ?? '')));
  process.stdout.write(`${JSON.stringify(answer)}\n`);
}
/* v8 ignore stop */
