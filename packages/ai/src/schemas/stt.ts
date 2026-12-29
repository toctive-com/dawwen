// SPDX-License-Identifier: AGPL-3.0-only
// The answer of `stt.transcribe` through the `openrouter-llm` adapter (03-ai §3.1, prompt v1): the transcript and nothing
// else. No segments, no timestamps and no language spans from the model (D-026): `langSpans` are computed in code.
import { z } from 'zod';

/** Five minutes of fast speech (4.5 words/s, 03-ai §3.4) is about 8,000 characters. */
export const MAX_TRANSCRIPT_CHARS = 20_000;

export const sttTranscriptSchema = z.object({
  /** Verbatim; empty when nothing was said. */
  text: z.string().max(MAX_TRANSCRIPT_CHARS),
});

export type SttTranscript = z.infer<typeof sttTranscriptSchema>;
