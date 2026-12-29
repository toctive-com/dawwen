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
  'table',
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
  // Spend caps: `ai`, `whatsapp` or `ops`
  'scope',
  // Outcome
  'code',
  'component',
] as const;

export type Field = (typeof FIELDS)[number];
export type Fields = { [Name in Field]?: string | number | boolean | undefined };

const ALLOWED = new Set<string>(FIELDS);
/** Looks like an id, a code or a route. Text has spaces, and Arabic text has other letters. */
const IDENTIFIER = /^[\w.:/@*{}-]{1,128}$/;

/** A phone number without its zero has ten digits. This still holds eleven days in milliseconds. */
const LARGEST = 1_000_000_000;

const isSafe = (value: string) => IDENTIFIER.test(value) && scrubText(value) === value;

/** Drops everything that is not a known field with a plain value, whatever TypeScript was told. */
export function safeFields(fields: Readonly<Record<string, unknown>>): Fields {
  const safe: Record<string, string | number | boolean> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (!ALLOWED.has(name) || value === undefined || value === null) continue;
    const isPlain =
      typeof value === 'boolean' ||
      (typeof value === 'number' && Math.abs(value) < LARGEST) ||
      (typeof value === 'string' && isSafe(value));
    safe[name] = isPlain ? value : '[removed]';
  }
  return safe;
}

const DIGIT = '[0-9\\u0660-\\u0669\\u06f0-\\u06f9]';
const UUID = '[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}(?![\\w-])';
const PATTERNS: [RegExp, string][] = [
  // Phone numbers, national ids and cards, also with separators. Our own ids are UUIDs.
  [
    new RegExp(`(?<![\\w-])(?!${UUID})\\+?${DIGIT}(?:[\\s().-]{0,3}${DIGIT}){8,}(?![\\w-])`, 'gu'),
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

const MAX_TEXT = 2000;

/** For messages of libraries. It cannot recognise words in Latin letters: never put a user's text in a message. */
export function scrubText(text: string): string {
  // A limit, because the patterns get slow on very long text. The last word may be half a number, so it goes too.
  const short =
    text.length > MAX_TEXT ? text.slice(0, MAX_TEXT).replace(/[^ ]{0,200}$/, '[cut]') : text;
  return PATTERNS.reduce(
    (result, [pattern, replacement]) => result.replace(pattern, replacement),
    short,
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
  const { name, code, constraint } = identifiersOf(error);
  return {
    type: name ?? 'Error',
    ...(code === undefined ? {} : { code }),
    ...(constraint === undefined ? {} : { constraint }),
    stack: placesOf(error),
    ...(error.cause === undefined || depth >= 3
      ? {}
      : { cause: safeError(error.cause, depth + 1) }),
  };
}

/** One place in the code: `at async Service.save (file:///app/dist/service.js:10:5)`. */
const PLACE =
  /^at (?:(?:async |new )*[\w$.<>#]+(?: \[as [\w$.]+\])? \((?:(?:file:\/\/|node:|\/)[^\s()]+:\d+:\d+|<anonymous>|native)\)|(?:async )?(?:file:\/\/|node:|\/)[^\s()]+:\d+:\d+)$/;

/** The stack starts with the message, which can have lines that look like places. */
function placesOf({ stack, message }: Error): string[] {
  if (typeof stack !== 'string') return [];
  const start = stack.indexOf(message);
  return stack
    .slice(start < 0 ? 0 : start + message.length)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length < 500 && PLACE.test(line) && scrubText(line) === line)
    .slice(0, 20);
}

type Identifiers = { [Name in 'name' | 'code' | 'constraint']?: string };

function identifiersOf(error: Error): Identifiers {
  const all = error as unknown as Record<string, unknown>;
  const found: Identifiers = {};
  for (const name of ['name', 'code', 'constraint'] as const) {
    const value = all[name];
    if (typeof value === 'string' && isSafe(value)) found[name] = value;
  }
  return found;
}
