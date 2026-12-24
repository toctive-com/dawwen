// SPDX-License-Identifier: AGPL-3.0-only
// The sandbox side of the file spool (02-architecture §8.1.2 item 2; the layout is in packages/core/src/media/spool.ts).
// One job at a time per lane: claim it, check the request and the input, run the operation under its wall clock, write
// the outputs and then `result.json`, and delete the input whatever happened.
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  jobIdSchema,
  MEDIA_REJECTED,
  type RejectionReason,
  SANDBOX_CAPS,
  SANDBOX_OUTPUTS,
  type SandboxLane,
  type SandboxRequest,
  sandboxRequestSchema,
  type SandboxResult,
  sandboxResultSchema,
} from '@dawwen/core';
import { type AudioTools, normalizeAudio } from './audio.js';
import type { ChildAnswer, ChildInput } from './child.js';
import { type Done, type JobContext, type JobPaths, Rejection } from './outcome.js';
import { runBounded } from './process.js';

/** Written into `in/<job>/` when the job starts. Found again after a restart, it means the job crashed the sandbox. */
export const CLAIM_MARKER = 'claimed';
export const REQUEST_FILE = 'request.json';
export const INPUT_FILE = 'input';
export const RESULT_FILE = 'result.json';

/** Runs an image or mail job in its own process and returns its answer. */
export type ChildRunner = (
  input: ChildInput,
  wallMs: number,
  signal: AbortSignal,
) => Promise<ChildAnswer>;

export interface SpoolOptions {
  lane: SandboxLane;
  /** Holds `in/` and `out/` of this lane. */
  spoolDir: string;
  /** Private scratch space (tmpfs). */
  workDir: string;
  tools: AudioTools;
  runChild?: ChildRunner | undefined;
  log?: ((line: Record<string, unknown>) => void) | undefined;
  /**
   * Ends every other process of the sandbox's user after each job, before its result is written: a decoder taken over
   * by its file may have left its process group to outlive the job, read the next input or change an output.
   */
  reap?: (() => void) | undefined;
}

const CHILD_SCRIPT = fileURLToPath(new URL('./child.js', import.meta.url));

/** Runs `node <script>` (dist/child.js) with a small heap, killed by the wall clock. */
export const childProcessRunner =
  (script = CHILD_SCRIPT): ChildRunner =>
  async (input, wallMs, signal) => {
    const run = await runBounded(
      process.execPath,
      ['--max-old-space-size=192', script, JSON.stringify(input)],
      {
        wallMs,
        killGraceMs: SANDBOX_CAPS.killGraceSeconds * 1000,
        cwd: input.paths.workDir,
        maxStdoutBytes: 256 * 1024,
        signal,
      },
    );
    if (run.killed === 'aborted') throw new Error('shutting down');
    if (run.killed === 'wall') return { rejected: 'timeout' };
    if (run.code !== 0) return { rejected: 'decode_failed' };
    try {
      return JSON.parse(run.stdout) as ChildAnswer;
    } catch {
      return { rejected: 'decode_failed' };
    }
  };

/** Opens a file only if it is a regular file and not a link, and reads at most `max` bytes of it. */
async function readSmallFile(path: string, max: number): Promise<string> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const { size } = await file.stat();
    if (size > max) throw new Rejection('invalid_request');
    const buffer = Buffer.alloc(size);
    await file.read(buffer, 0, size, 0);
    return buffer.toString('utf8');
  } finally {
    await file.close();
  }
}

const isMissing = (error: unknown) => (error as { code?: string }).code === 'ENOENT';

export class Spool {
  readonly #options: SpoolOptions;
  readonly #in: string;
  readonly #out: string;
  readonly #log: NonNullable<SpoolOptions['log']>;

  constructor(options: SpoolOptions) {
    this.#options = options;
    this.#in = join(options.spoolDir, 'in');
    this.#out = join(options.spoolDir, 'out');
    this.#log = options.log ?? (() => undefined);
  }

  /** The jobs waiting in `in/`, oldest first. A name that is not a job id (such as `<id>.tmp`) is not a job yet. */
  async pending(): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(this.#in);
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
    const jobs: { name: string; time: number }[] = [];
    for (const name of names) {
      if (!jobIdSchema.safeParse(name).success) continue;
      const entry = await lstat(join(this.#in, name)).catch(() => null);
      // A link could point anywhere; it is not a job, and it is removed.
      if (entry?.isSymbolicLink()) await rm(join(this.#in, name), { force: true });
      else if (entry?.isDirectory()) jobs.push({ name, time: entry.mtimeMs });
    }
    return jobs
      .sort((a, b) => a.time - b.time || a.name.localeCompare(b.name))
      .map(({ name }) => name);
  }

  /** Runs one job to its end. Returns its result, or null when a shutdown interrupted it (it runs again later). */
  async process(job: string, signal: AbortSignal): Promise<SandboxResult | null> {
    const jobIn = join(this.#in, job);
    const outDir = join(this.#out, job);
    const workDir = join(this.#options.workDir, job);
    const started = Date.now();
    let interrupted = false;
    let result: SandboxResult;
    try {
      await rm(outDir, { recursive: true, force: true });
      await mkdir(outDir, { recursive: true, mode: 0o700 });
      await rm(workDir, { recursive: true, force: true });
      await mkdir(workDir, { recursive: true, mode: 0o700 });
      const done = await this.#run(
        job,
        jobIn,
        { input: join(jobIn, INPUT_FILE), outDir, workDir },
        signal,
      );
      result = { v: 1, job, status: 'ok', op: done.op, outputs: done.outputs, meta: done.meta };
    } catch (error) {
      if (signal.aborted) interrupted = true;
      const reason: RejectionReason = error instanceof Rejection ? error.reason : 'decode_failed';
      if (!(error instanceof Rejection) && !interrupted) {
        this.#log({ level: 'error', msg: 'Sandbox job failed', job_id: job, error: String(error) });
      }
      result = { v: 1, job, status: 'rejected', code: MEDIA_REJECTED, reason };
    }
    this.#options.reap?.();
    await rm(workDir, { recursive: true, force: true });
    if (interrupted) {
      // Not this file's fault: it is tried again after the restart.
      await rm(join(jobIn, CLAIM_MARKER), { force: true });
      await rm(outDir, { recursive: true, force: true });
      return null;
    }
    if (result.status === 'rejected') {
      // Half-written outputs are never left for the worker.
      await rm(outDir, { recursive: true, force: true });
      await mkdir(outDir, { recursive: true, mode: 0o700 });
    }
    await this.#writeResult(outDir, sandboxResultSchema.parse(result));
    // The input is deleted after use (02 §8.1.2 item 2), whatever the outcome.
    await rm(jobIn, { recursive: true, force: true });
    this.#log({
      level: 'info',
      msg: 'Sandbox job finished',
      job_id: job,
      lane: this.#options.lane,
      status: result.status,
      ...(result.status === 'rejected' ? { reason: result.reason } : { op: result.op }),
      duration_ms: Date.now() - started,
    });
    return result;
  }

  async #run(
    job: string,
    jobIn: string,
    paths: JobPaths,
    signal: AbortSignal,
  ): Promise<Done & { op: SandboxRequest['op'] }> {
    // A marker from an earlier start: this file stopped the sandbox once, so it is not opened again.
    const marker = join(jobIn, CLAIM_MARKER);
    try {
      await writeFile(marker, String(Date.now()), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if ((error as { code?: string }).code === 'EEXIST') throw new Rejection('crashed');
      throw error;
    }

    let request: SandboxRequest;
    try {
      const text = await readSmallFile(join(jobIn, REQUEST_FILE), SANDBOX_CAPS.requestBytes);
      request = sandboxRequestSchema.parse(JSON.parse(text));
    } catch {
      throw new Rejection('invalid_request');
    }
    // Images and mail run on the short lane only (02 §8.1.2 item 2).
    if (request.op !== 'audio.normalize' && this.#options.lane !== 'short') {
      throw new Rejection('invalid_request');
    }

    const input = await lstat(paths.input).catch((error: unknown) => {
      if (isMissing(error)) throw new Rejection('input_missing');
      throw error;
    });
    if (!input.isFile()) throw new Rejection('input_missing');
    if (input.size > request.limits.input_bytes) throw new Rejection('input_too_large');
    if (input.size === 0) throw new Rejection('decode_failed');

    const context: JobContext = { ...paths, lane: this.#options.lane, signal };
    const done =
      request.op === 'audio.normalize'
        ? await normalizeAudio(this.#options.tools, request, context)
        : await this.#child({ request, paths }, request.limits.wall_s * 1000, signal);
    await this.#checkOutputs(request, paths.outDir, done);
    return { ...done, op: request.op };
  }

  async #child(input: ChildInput, wallMs: number, signal: AbortSignal): Promise<Done> {
    const answer = await (this.#options.runChild ?? childProcessRunner())(input, wallMs, signal);
    if ('rejected' in answer) throw new Rejection(answer.rejected);
    return answer.done;
  }

  /** The outputs are what the operation may write, really there, regular files of the size given, within the cap. */
  async #checkOutputs(request: SandboxRequest, outDir: string, done: Done): Promise<void> {
    const allowed = SANDBOX_OUTPUTS[request.op];
    let total = 0;
    for (const output of done.outputs) {
      if (!allowed.name.test(output.name)) throw new Rejection('decode_failed');
      const entry = await lstat(join(outDir, output.name)).catch(() => null);
      if (!entry?.isFile() || entry.size !== output.bytes) throw new Rejection('decode_failed');
      total += entry.size;
    }
    if (total > request.limits.output_bytes) throw new Rejection('output_too_large');
    // Nothing else stays in out/<job>/.
    const listed = new Set(done.outputs.map(({ name }) => name));
    for (const name of await readdir(outDir)) {
      if (!listed.has(name)) await rm(join(outDir, name), { recursive: true, force: true });
    }
  }

  /** `result.json` appears in one rename, after every output, so the worker never reads half of it. */
  async #writeResult(outDir: string, result: SandboxResult): Promise<void> {
    const temporary = join(outDir, `.${RESULT_FILE}.tmp`);
    await writeFile(temporary, JSON.stringify(result), { mode: 0o600 });
    await rename(temporary, join(outDir, RESULT_FILE));
  }
}
