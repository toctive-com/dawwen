// SPDX-License-Identifier: AGPL-3.0-only
// The file-spool protocol between `worker` and `sandbox` (02-architecture §8.1.2 item 2). Both sides parse with these
// schemas; neither trusts the other's files without them.
//
//   <spool>/<lane>/in/<job>/input          the file to open, written by the worker
//   <spool>/<lane>/in/<job>/request.json   what to do with it (a `SandboxRequest`)
//   <spool>/<lane>/out/<job>.claimed       written by the sandbox when it starts the job, removed when it ends
//   <spool>/<lane>/out/<job>/…             the outputs, then `result.json` (a `SandboxResult`), written last
//
// The spool is one-way. `in/` belongs to the worker (`SPOOL_UID`), and the sandbox (`SANDBOX_UID`) only reads it
// through the shared group: it can create, rename or delete nothing there. `out/` belongs to the sandbox, with the
// group's read and write and the setgid bit, so the worker can read and delete what the sandbox wrote. The worker
// builds `in/<job>.tmp/` and renames it to `in/<job>/`, so the sandbox never sees half a job; the sandbox renames
// `result.json` into place after the outputs, so a `result.json` means the job is complete. The worker deletes
// `in/<job>/` once it has read the result or withdrawn the job. No path or URL inside a request ever points anywhere
// else: the sandbox opens `input` only.
import { z } from 'zod';

/** The user of `worker`, which owns `in/` (and the lane's directory) of each spool. */
export const SPOOL_UID = 65532;
/** The group of the spool, shared by `worker` and the sandboxes. */
export const SPOOL_GID = 65532;
/**
 * The user of `sandbox` and `sandbox-long`: not the worker's, so a decoder taken over by its file cannot change a job
 * in `in/`, and the reaper's `kill(-1)` can only ever reach the sandbox's own processes.
 */
export const SANDBOX_UID = 65533;

/** The modes of the spool. What is in `in/` the group may read, never write; what is in `out/` it may read and delete. */
export const SPOOL_MODES = {
  /** `<lane>/`, `<lane>/in/` and each `in/<job>/`, owned by `SPOOL_UID`. */
  inDir: 0o750,
  /** `input` and `request.json`. */
  inFile: 0o640,
  /** `<lane>/out/` and each `out/<job>/`, owned by `SANDBOX_UID`; setgid, so all of it has the spool's group. */
  outDir: 0o2770,
  /** `result.json`, the claimed marker and the outputs. */
  outFile: 0o640,
} as const;

export const SPOOL_FILES = {
  input: 'input',
  request: 'request.json',
  result: 'result.json',
} as const;

/**
 * The sandbox's marker of a started job, next to its outputs in `out/` (the sandbox cannot write in `in/`). Found again
 * without a result after a restart, it means the job stopped the sandbox. Not a job id, so never taken for one.
 */
export const claimMarkerName = (job: string) => `${job}.claimed`;

/** The two audio lanes of 02 §6.1, one `sandbox` container each. Images and mail use the short lane. */
export const SANDBOX_LANES = ['short', 'long'] as const;
export type SandboxLane = (typeof SANDBOX_LANES)[number];

export const SANDBOX_OPERATIONS = ['audio.normalize', 'image.reencode', 'mime.parse'] as const;
export type SandboxOperation = (typeof SANDBOX_OPERATIONS)[number];

export function isSandboxOperation(value: unknown): value is SandboxOperation {
  return SANDBOX_OPERATIONS.some((operation) => operation === value);
}

/** `captures.failure_code` of a file the sandbox refused (02 §8.1.2): the audio stays, the capture offers Retry. */
export const MEDIA_REJECTED = 'E_MEDIA_REJECTED';

const MiB = 1024 * 1024;

/**
 * The hard caps of 02 §8.1.2 items 3–5. A request may ask for less, never for more: the sandbox applies the smaller of
 * the two, so a wrong or hostile request cannot widen them.
 */
export const SANDBOX_CAPS = {
  audio: {
    /** 02 §3.5. */
    inputBytes: 2 * 1024 * MiB,
    /** The short lane refuses a longer file outright (§6.1, `AUDIO_SHORT_MAX_S`). */
    shortLaneSeconds: 600,
    /** The longest file the long lane accepts. */
    totalSeconds: 4 * 3600,
    /** One job never converts more than this: a long file goes through in windows (§6.1). */
    windowSeconds: 600,
    /** 10 minutes of 16 kHz mono Opus at 24 kbit/s are about 1.8 MB; this leaves room. */
    outputBytes: 16 * MiB,
    /** Wall time per job: max(60 s, 0.5 × the converted span), and never more than 300 s. */
    minWallSeconds: 60,
    maxWallSeconds: 300,
    /** Probing a file takes no longer than this. */
    probeSeconds: 30,
  },
  image: {
    inputBytes: 25 * MiB,
    pixels: 40_000_000,
    /** The longest edge of the re-encoded copy. */
    edge: 4096,
    outputBytes: 25 * MiB,
    wallSeconds: 60,
  },
  mime: {
    /** Also the cap of the email Worker (02 §4.4). */
    inputBytes: 25 * MiB,
    parts: 50,
    nesting: 10,
    /** All headers of all parts together. */
    headerBytes: 256 * 1024,
    /** The text of the mail, after HTML was reduced to text. */
    textBytes: 1 * MiB,
    /** The decoded attachments together can be larger than the base64 they came in only by rounding. */
    outputBytes: 26 * MiB,
    wallSeconds: 60,
  },
  /** Seconds after SIGTERM before SIGKILL (`timeout --kill-after=5`). */
  killGraceSeconds: 5,
  /** The request manifest itself. */
  requestBytes: 16 * 1024,
} as const;

/** A job id names two directories, so it is a plain word: a uuid in practice. */
export const jobIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'not a job id');

const positive = z.int().positive();
const seconds = z.number().positive().finite();

const audioRequestSchema = z.strictObject({
  op: z.literal('audio.normalize'),
  limits: z.strictObject({
    input_bytes: positive.max(SANDBOX_CAPS.audio.inputBytes),
    output_bytes: positive.max(SANDBOX_CAPS.audio.outputBytes),
    /** The longest file the worker expects; the lane's own cap applies as well. */
    duration_s: seconds.max(SANDBOX_CAPS.audio.totalSeconds),
    wall_s: seconds.max(SANDBOX_CAPS.audio.maxWallSeconds),
  }),
  /** The part of a long file this job converts (long lane). Without it, the whole file. */
  window: z
    .strictObject({
      start_s: z.number().min(0).finite(),
      duration_s: seconds.max(SANDBOX_CAPS.audio.windowSeconds),
    })
    .optional(),
});

const imageRequestSchema = z.strictObject({
  op: z.literal('image.reencode'),
  limits: z.strictObject({
    input_bytes: positive.max(SANDBOX_CAPS.image.inputBytes),
    output_bytes: positive.max(SANDBOX_CAPS.image.outputBytes),
    pixels: positive.max(SANDBOX_CAPS.image.pixels),
    wall_s: seconds.max(SANDBOX_CAPS.image.wallSeconds),
  }),
});

const mimeRequestSchema = z.strictObject({
  op: z.literal('mime.parse'),
  limits: z.strictObject({
    input_bytes: positive.max(SANDBOX_CAPS.mime.inputBytes),
    output_bytes: positive.max(SANDBOX_CAPS.mime.outputBytes),
    parts: positive.max(SANDBOX_CAPS.mime.parts),
    nesting: positive.max(SANDBOX_CAPS.mime.nesting),
    header_bytes: positive.max(SANDBOX_CAPS.mime.headerBytes),
    wall_s: seconds.max(SANDBOX_CAPS.mime.wallSeconds),
  }),
});

export const sandboxRequestSchema = z.discriminatedUnion('op', [
  audioRequestSchema,
  imageRequestSchema,
  mimeRequestSchema,
]);
export type SandboxRequest = z.infer<typeof sandboxRequestSchema>;
export type AudioRequest = z.infer<typeof audioRequestSchema>;
export type ImageRequest = z.infer<typeof imageRequestSchema>;
export type MimeRequest = z.infer<typeof mimeRequestSchema>;

/** The limits of each operation at its caps: what the worker asks for unless it knows better. */
export const DEFAULT_LIMITS: {
  [K in SandboxOperation]: Extract<SandboxRequest, { op: K }>['limits'];
} = {
  'audio.normalize': {
    input_bytes: SANDBOX_CAPS.audio.inputBytes,
    output_bytes: SANDBOX_CAPS.audio.outputBytes,
    duration_s: SANDBOX_CAPS.audio.totalSeconds,
    wall_s: SANDBOX_CAPS.audio.maxWallSeconds,
  },
  'image.reencode': {
    input_bytes: SANDBOX_CAPS.image.inputBytes,
    output_bytes: SANDBOX_CAPS.image.outputBytes,
    pixels: SANDBOX_CAPS.image.pixels,
    wall_s: SANDBOX_CAPS.image.wallSeconds,
  },
  'mime.parse': {
    input_bytes: SANDBOX_CAPS.mime.inputBytes,
    output_bytes: SANDBOX_CAPS.mime.outputBytes,
    parts: SANDBOX_CAPS.mime.parts,
    nesting: SANDBOX_CAPS.mime.nesting,
    header_bytes: SANDBOX_CAPS.mime.headerBytes,
    wall_s: SANDBOX_CAPS.mime.wallSeconds,
  },
};

/** Why the sandbox refused a file. Logged and kept with the job; the user sees only `E_MEDIA_REJECTED`. */
export const REJECTION_REASONS = [
  'invalid_request',
  'input_missing',
  'input_too_large',
  'format_not_allowed',
  'codec_not_allowed',
  'no_audio',
  'duration_unknown',
  'duration_over_cap',
  'too_many_pixels',
  'too_many_parts',
  'too_deep',
  'headers_too_large',
  'decode_failed',
  'output_too_large',
  'timeout',
  /** The sandbox stopped in the middle of this job before, so it does not try again. */
  'crashed',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

/** Each operation writes exactly these outputs; anything else in `out/<job>/` is ignored and deleted. */
export const SANDBOX_OUTPUTS = {
  'audio.normalize': { name: /^normalized\.opus$/, type: 'audio/ogg' },
  'image.reencode': { name: /^image\.jpg$/, type: 'image/jpeg' },
  'mime.parse': { name: /^(message\.json|attachment-([1-9]|[1-4][0-9]|50))$/, type: null },
} as const;

export const outputSchema = z.strictObject({
  name: z.string().regex(/^[a-z0-9.-]{1,32}$/),
  type: z.enum(['audio/ogg', 'image/jpeg', 'application/json', 'application/octet-stream']),
  bytes: z.int().min(0),
});
export type SandboxOutput = z.infer<typeof outputSchema>;

const audioMetaSchema = z.strictObject({
  /** The container of the input as ffprobe names it, e.g. `ogg` or `mov,mp4,m4a,3gp,3g2,mj2`. */
  source_format: z.string().max(100),
  source_codec: z.string().max(50),
  /** Of the whole input. */
  source_duration_s: z.number().min(0).finite(),
  /** Of the output. */
  duration_s: z.number().min(0).finite(),
});
const imageMetaSchema = z.strictObject({
  source_format: z.enum(['jpeg', 'png', 'webp', 'gif', 'avif']),
  width: positive,
  height: positive,
});
const mimeMetaSchema = z.strictObject({ attachments: z.int().min(0) });

export const sandboxResultSchema = z.discriminatedUnion('status', [
  z.strictObject({
    v: z.literal(1),
    job: jobIdSchema,
    status: z.literal('ok'),
    op: z.enum(SANDBOX_OPERATIONS),
    outputs: z.array(outputSchema).max(51),
    meta: z.union([audioMetaSchema, imageMetaSchema, mimeMetaSchema]),
  }),
  z.strictObject({
    v: z.literal(1),
    job: jobIdSchema,
    status: z.literal('rejected'),
    code: z.literal(MEDIA_REJECTED),
    reason: z.enum(REJECTION_REASONS),
  }),
]);
export type SandboxResult = z.infer<typeof sandboxResultSchema>;
export type AudioMeta = z.infer<typeof audioMetaSchema>;
export type ImageMeta = z.infer<typeof imageMetaSchema>;
export type MimeMeta = z.infer<typeof mimeMetaSchema>;

/** `message.json` of `mime.parse`: plain text only, nothing to render; attachments are opaque files. */
export const parsedMailSchema = z.strictObject({
  subject: z.string().max(2000).nullable(),
  from: z.string().max(1000).nullable(),
  to: z.array(z.string().max(1000)).max(200),
  date: z.string().max(100).nullable(),
  message_id: z.string().max(1000).nullable(),
  text: z.string(),
  attachments: z
    .array(
      z.strictObject({
        file: z.string().regex(/^attachment-([1-9]|[1-4][0-9]|50)$/),
        /** What the mail says, for display only; never used as a path. */
        filename: z.string().max(255).nullable(),
        /** What the mail declares; the server decides from its own allow-list how to serve it (§8.1.2 item 6). */
        declared_type: z.string().max(255),
        bytes: z.int().min(0),
      }),
    )
    .max(SANDBOX_CAPS.mime.parts),
});
export type ParsedMail = z.infer<typeof parsedMailSchema>;

/**
 * The wall time of an audio job, once the sandbox knows how long the converted span is: max(60 s, 0.5 × span), never
 * more than the request allows or 300 s (02 §8.1.2 item 3).
 */
export function audioWallSeconds(spanSeconds: number, requested: number): number {
  const { minWallSeconds, maxWallSeconds } = SANDBOX_CAPS.audio;
  return Math.min(requested, maxWallSeconds, Math.max(minWallSeconds, 0.5 * spanSeconds));
}

/** How long the worker waits for `result.json` before it gives up on a job. */
export function resultDeadlineSeconds(request: SandboxRequest): number {
  const probe = request.op === 'audio.normalize' ? SANDBOX_CAPS.audio.probeSeconds * 2 : 0;
  return probe + request.limits.wall_s + SANDBOX_CAPS.killGraceSeconds + 30;
}
