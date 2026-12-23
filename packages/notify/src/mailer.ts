// SPDX-License-Identifier: AGPL-3.0-only
// Sends emails. Production uses Resend (D-020); development prints them and tests keep them.
import type { Email } from './email.js';

export interface Mail extends Email {
  to: string;
  /** Resend sends a mail once per key for 24 hours, so a retry cannot send it twice. */
  idempotencyKey?: string;
}

export interface Mailer {
  /** Resolves when the provider has accepted the mail. Throws `MailError` otherwise. */
  send(mail: Mail): Promise<void>;
}

/** The provider refused or did not answer. The message has the status, never the address or the content. */
export class MailError extends Error {
  override name = 'MailError';
}

export interface ResendOptions {
  apiKey: string;
  /** The sender, for example `Dawwen <signin@dawwen.toctive.com>`. */
  from: string;
  /** Only for tests. */
  endpoint?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** https://resend.com/docs/api-reference/emails/send-email */
export function createResendMailer({
  apiKey,
  from,
  endpoint = 'https://api.resend.com/emails',
  fetch: send = fetch,
  timeoutMs = 10_000,
}: ResendOptions): Mailer {
  return {
    async send({ to, subject, text, html, idempotencyKey }) {
      let response: Response;
      try {
        response = await send(endpoint, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${apiKey}`,
            'content-type': 'application/json',
            ...(idempotencyKey && { 'idempotency-key': idempotencyKey }),
          },
          body: JSON.stringify({ from, to: [to], subject, text, html }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        throw new MailError('Resend did not answer', { cause: error });
      }
      // The body of an error can repeat the address, so it stays unread.
      await response.body?.cancel();
      if (!response.ok) throw new MailError(`Resend refused the mail: ${response.status}`);
    },
  };
}

/** For development: the mail is printed where the developer runs the API, never into the logs that are collected. */
export function createConsoleMailer(write: (text: string) => void): Mailer {
  return {
    send({ to, subject, text }) {
      write(`\n--- Email to ${to}: ${subject}\n${text}---\n`);
      return Promise.resolve();
    },
  };
}

/** For tests: keeps every mail. */
export interface MemoryMailer extends Mailer {
  readonly sent: Mail[];
  /** The next calls throw, as if the provider were down. */
  fail: boolean;
}

export function createMemoryMailer(): MemoryMailer {
  const mailer: MemoryMailer = {
    sent: [],
    fail: false,
    send(mail) {
      if (mailer.fail) return Promise.reject(new MailError('The test mailer is down'));
      mailer.sent.push(mail);
      return Promise.resolve();
    },
  };
  return mailer;
}
