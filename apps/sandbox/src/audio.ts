// SPDX-License-Identifier: AGPL-3.0-only
// audio.normalize: any allowed recording → 16 kHz mono Opus (02-architecture §8.1.2 item 3, §6.2 `normalize`).
//
// The ffmpeg of the image is built with the file protocol only and the demuxers and decoders below (docs/sandbox.md),
// so `http:`, `concat:`, `subfile:`, HLS playlists and concat lists cannot even be opened. The flags say it once more.
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type AudioMeta,
  type AudioRequest,
  audioWallSeconds,
  SANDBOX_CAPS,
  type SandboxLane,
} from '@dawwen/core';
import { z } from 'zod';
import { type Done, type JobContext, Rejection } from './outcome.js';
import { type BoundedRun, runBounded } from './process.js';

export const AUDIO_OUTPUT = 'normalized.opus';

/**
 * Containers, exactly as ffprobe names their demuxer: m4a/mp4/mov/3gp, webm/matroska, ogg, wav, mp3, aac (ADTS), flac,
 * amr. These are what phones, browsers and WhatsApp send (verify with real clients in M1).
 */
export const ALLOWED_FORMATS = [
  'mov,mp4,m4a,3gp,3g2,mj2',
  'matroska,webm',
  'ogg',
  'wav',
  'mp3',
  'aac',
  'flac',
  'amr',
] as const;

/** Audio codecs the image can decode. Video is never decoded: only the first audio stream is mapped. */
export const ALLOWED_CODECS = [
  'aac',
  'mp3',
  'opus',
  'vorbis',
  'flac',
  'alac',
  'amr_nb',
  'amr_wb',
  'pcm_s16le',
  'pcm_s16be',
  'pcm_s24le',
  'pcm_s32le',
  'pcm_f32le',
  'pcm_f64le',
  'pcm_u8',
  'pcm_alaw',
  'pcm_mulaw',
] as const;

/** Only `file:`; the build has nothing else, and `pipe` is not needed either. */
const PROTOCOLS = ['-protocol_whitelist', 'file'];

export const probeArgs = (path: string): string[] => [
  '-hide_banner',
  ...['-v', 'error'],
  ...PROTOCOLS,
  ...['-show_entries', 'format=format_name,duration:stream=index,codec_type,codec_name'],
  ...['-of', 'json'],
  `file:${path}`,
];

const probeSchema = z.object({
  format: z.object({ format_name: z.string(), duration: z.string().optional() }),
  streams: z
    .array(z.object({ codec_type: z.string().optional(), codec_name: z.string().optional() }))
    .default([]),
});

export interface Probe {
  format: string;
  /** The first audio stream's codec, or null without one. */
  codec: string | null;
  /** Seconds, or null when the file does not say. */
  duration: number | null;
}

export function parseProbe(stdout: string): Probe {
  let json: unknown;
  try {
    json = JSON.parse(stdout);
  } catch {
    throw new Rejection('decode_failed');
  }
  const parsed = probeSchema.safeParse(json);
  if (!parsed.success) throw new Rejection('decode_failed');
  const { format, streams } = parsed.data;
  const duration = format.duration === undefined ? Number.NaN : Number(format.duration);
  return {
    format: format.format_name,
    codec: streams.find(({ codec_type }) => codec_type === 'audio')?.codec_name ?? null,
    duration: Number.isFinite(duration) && duration >= 0 ? duration : null,
  };
}

/** What a job converts: from `start` for `span` seconds. */
export interface Plan {
  start: number;
  span: number;
  wallSeconds: number;
}

/**
 * Applies the allow-lists and caps to a probed file. The short lane refuses a file over 600 s outright; the long lane
 * takes up to 4 h, one window of at most 600 s per job.
 */
export function planAudio(probe: Probe, request: AudioRequest, lane: SandboxLane): Plan {
  const caps = SANDBOX_CAPS.audio;
  if (!(ALLOWED_FORMATS as readonly string[]).includes(probe.format)) {
    throw new Rejection('format_not_allowed');
  }
  if (probe.codec === null) throw new Rejection('no_audio');
  if (!(ALLOWED_CODECS as readonly string[]).includes(probe.codec)) {
    throw new Rejection('codec_not_allowed');
  }
  if (probe.duration === null) throw new Rejection('duration_unknown');
  const laneCap = lane === 'short' ? caps.shortLaneSeconds : caps.totalSeconds;
  if (probe.duration > Math.min(laneCap, request.limits.duration_s)) {
    throw new Rejection('duration_over_cap');
  }
  if (probe.duration === 0) throw new Rejection('no_audio');
  const start = request.window?.start_s ?? 0;
  if (start >= probe.duration) throw new Rejection('invalid_request');
  const span = Math.min(request.window?.duration_s ?? probe.duration, probe.duration - start);
  if (span > caps.windowSeconds) throw new Rejection('duration_over_cap');
  return { start, span, wallSeconds: audioWallSeconds(span, request.limits.wall_s) };
}

/**
 * Fixed arguments: nothing from the file or the request but numbers the sandbox checked. `-t` stops at the planned span
 * even when the header lied about the duration, `-fs` at the output cap, `-timelimit` at the CPU time of two threads
 * for the wall time (`ulimit -t`, which ffmpeg sets itself).
 */
export function transcodeArgs(input: string, output: string, plan: Plan, outputBytes: number) {
  const seconds = (value: number) => value.toFixed(3);
  return [
    '-nostdin',
    '-hide_banner',
    ...['-loglevel', 'error'],
    ...PROTOCOLS,
    ...['-threads', '2'],
    ...['-filter_threads', '1'],
    ...['-timelimit', String(Math.ceil(plan.wallSeconds * 2))],
    ...(plan.start > 0 ? ['-ss', seconds(plan.start)] : []),
    ...['-i', `file:${input}`],
    ...['-t', seconds(plan.span)],
    ...['-map', '0:a:0', '-vn', '-sn', '-dn'],
    ...['-map_metadata', '-1', '-map_chapters', '-1'],
    ...['-ac', '1', '-ar', '16000'],
    ...['-c:a', 'libopus', '-b:a', '24k', '-threads', '2'],
    ...['-fs', String(outputBytes)],
    ...['-f', 'ogg', '-y'],
    `file:${output}`,
  ];
}

export interface AudioTools {
  ffmpeg: string;
  ffprobe: string;
}

const killGraceMs = SANDBOX_CAPS.killGraceSeconds * 1000;

async function probe(tools: AudioTools, path: string, context: JobContext): Promise<Probe> {
  const run = await runBounded(tools.ffprobe, probeArgs(path), {
    wallMs: SANDBOX_CAPS.audio.probeSeconds * 1000,
    killGraceMs,
    cwd: context.workDir,
    maxStdoutBytes: 64 * 1024,
    signal: context.signal,
  });
  failOnKill(run);
  if (run.code !== 0) throw new Rejection('format_not_allowed');
  return parseProbe(run.stdout);
}

function failOnKill(run: BoundedRun): void {
  if (run.killed === 'aborted') throw new Error('shutting down');
  if (run.killed === 'output') throw new Rejection('decode_failed');
  if (run.killed === 'wall') throw new Rejection('timeout');
}

export async function normalizeAudio(
  tools: AudioTools,
  request: AudioRequest,
  context: JobContext,
): Promise<Done> {
  const source = await probe(tools, context.input, context);
  const plan = planAudio(source, request, context.lane);
  const output = join(context.outDir, AUDIO_OUTPUT);
  const outputBytes = request.limits.output_bytes;
  const run = await runBounded(
    tools.ffmpeg,
    transcodeArgs(context.input, output, plan, outputBytes),
    {
      wallMs: plan.wallSeconds * 1000,
      killGraceMs,
      cwd: context.workDir,
      maxStdoutBytes: 0,
      signal: context.signal,
    },
  );
  failOnKill(run);
  // ffmpeg ends with a signal when `-timelimit` (RLIMIT_CPU) hits it.
  if (run.signal === 'SIGXCPU' || run.signal === 'SIGKILL') throw new Rejection('timeout');
  if (run.code !== 0) throw new Rejection('decode_failed');
  const { size } = await stat(output);
  // `-fs` stops at the cap without an error, so a file that reached it was cut short.
  if (size === 0) throw new Rejection('decode_failed');
  if (size >= outputBytes) throw new Rejection('output_too_large');
  const result = await probe(tools, output, context);
  const meta: AudioMeta = {
    source_format: source.format,
    source_codec: source.codec ?? '',
    source_duration_s: source.duration ?? 0,
    duration_s: result.duration ?? plan.span,
  };
  return { outputs: [{ name: AUDIO_OUTPUT, type: 'audio/ogg', bytes: size }], meta };
}
