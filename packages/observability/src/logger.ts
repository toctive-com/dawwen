// SPDX-License-Identifier: AGPL-3.0-only
import { AsyncLocalStorage } from 'node:async_hooks';
import { context, trace } from '@opentelemetry/api';
import { type DestinationStream, pino } from 'pino';
import { type Fields, safeError, safeFields, scrubText } from './fields.js';

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Accepts only fixed text: `log.info(title)` and `log.info(`Saved ${title}`)` do not compile. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` matches exactly the open-ended string types
type Fixed<Text extends string> = {} extends Record<Text, 1> ? never : Text;

export interface Logger {
  debug: <Text extends string>(message: Fixed<Text>, fields?: Fields) => void;
  info: <Text extends string>(message: Fixed<Text>, fields?: Fields) => void;
  warn: <Text extends string>(message: Fixed<Text>, fields?: Fields & { error?: unknown }) => void;
  error: <Text extends string>(message: Fixed<Text>, fields?: Fields & { error?: unknown }) => void;
  /** For messages of libraries: recognisable personal data is masked. */
  external: (level: Exclude<LogLevel, 'silent'>, message: string, fields?: Fields) => void;
}

export interface LoggerOptions {
  service: string;
  level: LogLevel;
  /** Standard output by default. */
  destination?: DestinationStream;
}

const current = new AsyncLocalStorage<Fields>();

/** Adds the fields to every log line of `work`, also in the functions that it calls. */
export function withLogFields<T>(fields: Fields, work: () => T): T {
  return current.run({ ...current.getStore(), ...fields }, work);
}

export function createLogger({ service, level, destination }: LoggerOptions): Logger {
  const log = pino(
    {
      level,
      base: { service },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      mixin: () => {
        const span = trace.getSpanContext(context.active());
        return {
          ...(span ? { trace_id: span.traceId, span_id: span.spanId } : {}),
          ...safeFields(current.getStore() ?? {}),
        };
      },
    },
    destination,
  );
  const write = (at: Exclude<LogLevel, 'silent'>, message: string, all: object = {}) => {
    const { error, ...fields } = all as Record<string, unknown>;
    log[at](
      { ...safeFields(fields), ...(error === undefined ? {} : { error: safeError(error) }) },
      scrubText(message),
    );
  };
  return {
    debug: (message, fields) => write('debug', message, fields),
    info: (message, fields) => write('info', message, fields),
    warn: (message, fields) => write('warn', message, fields),
    error: (message, fields) => write('error', message, fields),
    external: write,
  };
}
