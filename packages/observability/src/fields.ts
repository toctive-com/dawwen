// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The only fields that logs and spans may have (06-quality §8.5): ids, hashes, names of things in the code, and
 * numbers. Add a field here only when its value can never be something a user said, wrote or received.
 */
export const FIELDS = [
  // Who and what
  'request_id',
  'tenant_id',
  'user_id',
  'device_id',
  'capture_id',
  'job_id',
  // HTTP. The route is the pattern, such as `/v1/items/:id`, never the address with its parameters.
  'method',
  'route',
  'status',
  // Jobs and pipeline
  'queue',
  'stage',
  'attempt',
  'count',
  'duration_ms',
  // AI calls (02-architecture §6.5)
  'task_key',
  'model_id',
  'provider',
  'fallback_depth',
  'input_tokens',
  'output_tokens',
  'cost_usd',
  // Outcome
  'code',
  'component',
] as const;

export type Field = (typeof FIELDS)[number];
export type Fields = { [Name in Field]?: string | number | boolean | undefined };

const ALLOWED = new Set<string>(FIELDS);
/** Looks like an id, a code or a route. Text has spaces, and Arabic text has other letters. */
const IDENTIFIER = /^[\w.:/@*{}-]{1,128}$/;

const isSafe = (value: string) => IDENTIFIER.test(value) && scrubText(value) === value;

/** Drops everything that is not a known field with a plain value, whatever TypeScript was told. */
export function safeFields(fields: Readonly<Record<string, unknown>>): Fields {
  const safe: Record<string, string | number | boolean> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (!ALLOWED.has(name) || value === undefined || value === null) continue;
    if (typeof value === 'number' || typeof value === 'boolean') safe[name] = value;
    else if (typeof value === 'string' && isSafe(value)) {
      safe[name] = value;
    } else safe[name] = '[removed]';
  }
  return safe;
}

const DIGIT = '[0-9\\u0660-\\u0669\\u06f0-\\u06f9]';
const UUID = '[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}(?![\\w-])';
const PATTERNS: [RegExp, string][] = [
  // Phone numbers, national ids and cards, also with separators. Our own ids are UUIDs.
  [
    new RegExp(`(?<![\\w-])(?!${UUID})\\+?${DIGIT}(?:[\\s().-]{0,2}${DIGIT}){8,}(?![\\w-])`, 'gu'),
    '[number]',
  ],
  // Our own messages are in English, so Arabic letters are somebody's words.
  [/\p{Script=Arabic}[\p{Script=Arabic}\p{M}\s\u200c-\u200f،؛؟]*/gu, '[text]'],
  [/[\w.+%-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  [/\b(?:Bearer\s+)?eyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[token]'],
  [/\bBearer\s+\S+/gi, '[token]'],
  [/\b(?:sk|pk|rk|ghp|gho|xox[a-z])[-_][\w-]{12,}/g, '[token]'],
  // user:password@ in a connection string
  [/\/\/[^\s/@]+@/g, '//[credentials]@'],
];

/** For messages of libraries. It cannot recognise words in Latin letters: never put a user's text in a message. */
export function scrubText(text: string): string {
  return PATTERNS.reduce(
    (result, [pattern, replacement]) => result.replace(pattern, replacement),
    text,
  );
}

export interface SafeError {
  type: string;
  code?: string;
  constraint?: string;
  /** Where it happened, without the message: messages often quote the input. */
  stack: string[];
  cause?: SafeError;
}

export function safeError(error: unknown, depth = 0): SafeError {
  if (!(error instanceof Error)) return { type: typeof error, stack: [] };
  const { code, constraint } = safeFieldsOfError(error);
  return {
    type: scrubText(error.name),
    ...(code === undefined ? {} : { code }),
    ...(constraint === undefined ? {} : { constraint }),
    stack: (error.stack ?? '')
      .split('\n')
      .filter((line) => /^\s+at .*(?::\d+:\d+\)?|\(native\)|<anonymous>\)?)$/.test(line))
      .slice(0, 20)
      .map((line) => line.trim()),
    ...(error.cause === undefined || depth >= 3
      ? {}
      : { cause: safeError(error.cause, depth + 1) }),
  };
}

function safeFieldsOfError(error: Error): { code?: string; constraint?: string } {
  const { code, constraint } = error as { code?: unknown; constraint?: unknown };
  const identifier = (value: unknown) =>
    typeof value === 'string' && isSafe(value) ? value : undefined;
  const [safeCode, safeConstraint] = [identifier(code), identifier(constraint)];
  return {
    ...(safeCode === undefined ? {} : { code: safeCode }),
    ...(safeConstraint === undefined ? {} : { constraint: safeConstraint }),
  };
}
