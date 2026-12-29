// SPDX-License-Identifier: AGPL-3.0-only
// The `openrouter-llm` speech adapter (03-ai §3.1): an audio chat model behind OpenRouter transcribes one chunk. The
// audio goes in an `input_audio` part, the system prompt is `stt.transcribe` with the §3.4 verbatim contract, and the
// answer is JSON `{text}` only (D-026). Retries, the `models` fallback, deadlines and hedging are the client's
// (03-ai §2.1); the timing is `none` until the alignment stage (§3.7), and the §3.4 plausibility checks run after it
// (T2.1-98).
import { randomBytes } from 'node:crypto';
import type { AiClient } from '../client/client.js';
import { AiError } from '../client/errors.js';
import type { Message } from '../client/request.js';
import { directProvider } from '../registry/override.js';
import type { ResolvedTask } from '../registry/resolve.js';
import { loadPrompt, type Prompt, renderPrompt } from '../prompt/template.js';
import { sttTranscriptSchema } from '../schemas/stt.js';
import { type AudioRef, langSpansOf, type SttProvider, type SttRequest } from './stt.js';

export const OPENROUTER_LLM = 'openrouter-llm';

/** The §3.3 cap of a chunk, overlap included. Size is no limit for the seed models (T2.1-91). */
export const OPENROUTER_LLM_MAX_SECONDS = 300;
/** F2.1 Behavior 3. */
export const MAX_KEYTERMS = 100;
/** Longer is not a name or a term but text, which has no place in a list of spelling hints. */
export const MAX_KEYTERM_CHARS = 64;
/** The chunker sends about 200 characters (03-ai §3.3 item 3); more is cut from the start. */
export const MAX_CONTEXT_CHARS = 400;

/** Tasks whose prompt carries the §3.4 verbatim contract. `stt.diarize` has its own prompt and output (F8.4). */
const TRANSCRIBE_TASKS = new Set(['stt.transcribe', 'stt.utterance']);

export interface OpenRouterLlmOptions {
  client: AiClient;
  /** Reads an `AudioRef` given by object key. Without it, only audio given as bytes can be sent. */
  readAudio?: ((key: string, signal: AbortSignal) => Promise<Uint8Array>) | undefined;
  /** For tests: the id that marks the data blocks of the user message. */
  blockId?: () => string;
  /** For tests: where the prompt files are. */
  promptsDir?: string | undefined;
}

export function createOpenRouterLlmStt(options: OpenRouterLlmOptions): SttProvider {
  const { client, readAudio, blockId = () => randomBytes(6).toString('hex') } = options;
  const prompts = new Map<string, Prompt>();
  const promptOf = (task: ResolvedTask) => {
    const key = `${task.key}@${task.promptVersion}`;
    let prompt = prompts.get(key);
    if (!prompt) {
      prompt = loadPrompt(task.key, task.promptVersion, options.promptsDir);
      prompts.set(key, prompt);
    }
    return prompt;
  };

  async function bytesOf(audio: AudioRef, signal: AbortSignal): Promise<Uint8Array> {
    if ('data' in audio) return audio.data;
    if (!readAudio) throw new Error(`${OPENROUTER_LLM}: no reader for audio given by object key`);
    return readAudio(audio.key, signal);
  }

  return {
    id: OPENROUTER_LLM,
    capabilities: {
      batch: true,
      streaming: false,
      diarization: false,
      wordTimestamps: false,
      keyterms: true,
      maxSecondsPerRequest: OPENROUTER_LLM_MAX_SECONDS,
    },
    // Third-party audio is sent with `provider.zdr: true`, so only endpoints that keep nothing get it (D-027).
    zdr: true,

    async transcribe(request) {
      const { audio, call, signal } = request;
      const task = taskFor(call.task, call.models);
      if (request.diarize) {
        throw new Error(`${OPENROUTER_LLM}: speakers are separated by stt.diarize, not here`);
      }
      if (audio.durationMs > OPENROUTER_LLM_MAX_SECONDS * 1000) {
        throw new AiError(
          'E_AI_TOO_LONG',
          `a chunk of ${String(audio.durationMs)} ms is over the ${String(OPENROUTER_LLM_MAX_SECONDS)} s cap`,
        );
      }
      const data = await bytesOf(audio, signal);
      const audioSeconds = audio.durationMs / 1000;
      const answer = await client.chat({
        task,
        tenantId: call.tenantId,
        userId: call.userId,
        subject: call.subject,
        messages: sttMessages(promptOf(task), request, data, blockId()),
        thirdParty: call.thirdParty,
        strictPrivacy: call.strictPrivacy,
        output: { name: 'stt_transcript', schema: sttTranscriptSchema },
        signal,
        deadline: call.deadline,
        audioSeconds,
      });
      const text = answer.output.text.trim();
      return {
        text,
        timing: 'none',
        segments: [],
        langSpans: langSpansOf(text),
        flags: [],
        provider: OPENROUTER_LLM,
        model: answer.model,
        costUsd: answer.usage.costUsd,
        audioSeconds,
      };
    },
  };
}

/** The task with only the models of this adapter's run of the chain. */
function taskFor(task: ResolvedTask, models: readonly string[] | undefined): ResolvedTask {
  if (!TRANSCRIBE_TASKS.has(task.key)) {
    throw new Error(`${OPENROUTER_LLM}: ${task.key} is not a transcription task`);
  }
  if (models === undefined) {
    const direct = task.models.filter((model) => directProvider(model) !== undefined);
    if (direct.length === 0) return task;
    throw new Error(
      `${OPENROUTER_LLM}: the chain has models of other adapters; pass this run's models`,
    );
  }
  const foreign = models.filter(
    (model) => directProvider(model) !== undefined || !task.models.includes(model),
  );
  if (models.length === 0 || foreign.length > 0) {
    throw new Error(`${OPENROUTER_LLM}: the run [${models.join(', ')}] is not part of ${task.key}`);
  }
  return { ...task, models: [...models] };
}

/** The system prompt, then the hints as data blocks and the audio (03-ai §3.4, §7.3 rule 3). */
export function sttMessages(
  prompt: Prompt,
  request: Pick<SttRequest, 'audio' | 'keyterms' | 'contextText'>,
  data: Uint8Array,
  id: string,
): Message[] {
  const keyterms = cleanKeyterms(request.keyterms);
  const context = cleanContext(request.contextText);
  const block = (name: string, body: string) =>
    `<${name} id="${id}">\n${body}${body ? '\n' : ''}</${name} id="${id}">`;
  return [
    { role: 'system', content: renderPrompt(prompt, {}) },
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: [
            block('keyterms', keyterms.join('\n')),
            block('previous_text', context),
            'Transcribe the audio verbatim.',
          ].join('\n\n'),
        },
        {
          type: 'input_audio',
          input_audio: { data: Buffer.from(data).toString('base64'), format: request.audio.format },
        },
      ],
    },
  ];
}

/** One line of plain text: no markup that could close a block, no control characters, single spaces. */
const flatten = (text: string) =>
  text
    .replace(/[<>\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** At most 100 distinct short terms, in the caller's order (the strongest first). */
export function cleanKeyterms(terms: readonly string[]): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const term of terms) {
    const clean = flatten(term);
    const key = clean.toLowerCase();
    if (!clean || clean.length > MAX_KEYTERM_CHARS || seen.has(key)) continue;
    seen.add(key);
    kept.push(clean);
    if (kept.length === MAX_KEYTERMS) break;
  }
  return kept;
}

/** The end of the previous chunk's transcript, at most `MAX_CONTEXT_CHARS`, cut at a space. */
export function cleanContext(text: string | undefined): string {
  const clean = flatten(text ?? '');
  if (clean.length <= MAX_CONTEXT_CHARS) return clean;
  const tail = clean.slice(-MAX_CONTEXT_CHARS);
  const space = tail.indexOf(' ');
  return space === -1 ? tail : tail.slice(space + 1);
}
