// SPDX-License-Identifier: AGPL-3.0-only
import type { Logger } from './logger.js';

/**
 * Sends the messages of NestJS to our log; implements its `LoggerService`. Product code uses `Logger` instead, which
 * accepts only fixed messages.
 */
export function nestLogger(log: Logger) {
  const at =
    (level: 'debug' | 'info' | 'warn' | 'error') =>
    (message: unknown, ...rest: unknown[]): void => {
      const component = rest.at(-1);
      const fields =
        typeof component === 'string' && /^\w{1,64}$/.test(component) ? { component } : {};
      if (message instanceof Error) {
        if (level === 'error' || level === 'warn')
          log[level]('Unexpected error', { ...fields, error: message });
        else log.external(level, message.name, fields);
      } else if (component === 'ExceptionsHandler') {
        // Something that is not an error was thrown, such as a string: it can contain anything.
        log.error('Unexpected error', { ...fields, error: message });
      } else if (typeof message === 'string') {
        log.external(level, message, fields);
      } else log.external(level, 'Message without text', fields);
    };
  return {
    log: at('info'),
    error: at('error'),
    fatal: at('error'),
    warn: at('warn'),
    debug: at('debug'),
    verbose: at('debug'),
  };
}
