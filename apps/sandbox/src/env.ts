// SPDX-License-Identifier: AGPL-3.0-only
import { SANDBOX_LANES } from '@dawwen/core';
import { z } from 'zod';

/** The sandbox never receives secrets (02-architecture §8.1.2). Nothing here is one. */
export const envSchema = z.object({
  SANDBOX_LANE: z.enum(SANDBOX_LANES).default('short').meta({
    description:
      'Which spool this container serves: short notes, images and mail, or meetings and long files.',
  }),
  SPOOL_DIR: z.string().startsWith('/').default('/spool').meta({
    description: 'The spool of this lane, shared with the worker: it holds `in/` and `out/`.',
  }),
  WORK_DIR: z.string().startsWith('/').default('/work').meta({
    description: 'A private scratch directory, a tmpfs in production.',
  }),
  FFMPEG_PATH: z.string().startsWith('/').default('/usr/local/bin/ffmpeg').meta({
    description: 'The ffmpeg of the image, built without network protocols (docs/sandbox.md).',
  }),
  FFPROBE_PATH: z.string().startsWith('/').default('/usr/local/bin/ffprobe').meta({
    description: 'The ffprobe that belongs to FFMPEG_PATH.',
  }),
  POLL_MS: z.coerce.number().int().min(50).max(5000).default(250).meta({
    description: 'How often the spool is checked for a new job, in milliseconds.',
  }),
});

export type Env = z.infer<typeof envSchema>;
