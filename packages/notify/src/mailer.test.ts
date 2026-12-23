// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, vi } from 'vitest';
import { createConsoleMailer, createMemoryMailer, createResendMailer, MailError } from './index.js';

const mail = {
  to: 'owner@example.com',
  subject: 'Sign in',
  text: 'Code 123456\n',
  html: '<p>Code 123456</p>',
};

test('Resend gets the mail with the key, the sender and the idempotency key', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(new Response('{"id":"x"}', { status: 200 })),
  );
  const mailer = createResendMailer({
    apiKey: 're_test',
    from: 'Dawwen <signin@example.com>',
    fetch,
  });
  await mailer.send({ ...mail, idempotencyKey: 'k1' });
  const [url, init] = fetch.mock.calls[0] ?? [];
  expect(url).toBe('https://api.resend.com/emails');
  expect(init?.method).toBe('POST');
  expect(init?.headers).toEqual({
    authorization: 'Bearer re_test',
    'content-type': 'application/json',
    'idempotency-key': 'k1',
  });
  expect(JSON.parse(init?.body as string)).toEqual({
    from: 'Dawwen <signin@example.com>',
    to: ['owner@example.com'],
    subject: 'Sign in',
    text: 'Code 123456\n',
    html: '<p>Code 123456</p>',
  });
  expect(init?.signal).toBeInstanceOf(AbortSignal);
});

test('a refusal of Resend names the status, not the address or the content', async () => {
  const fetch = () =>
    Promise.resolve(new Response('{"message":"owner@example.com is invalid"}', { status: 422 }));
  const mailer = createResendMailer({ apiKey: 're_test', from: 'x@example.com', fetch });
  const error = await mailer.send(mail).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(MailError);
  expect(String(error)).toBe('MailError: Resend refused the mail: 422');
});

test('a network failure is a MailError', async () => {
  const fetch = () => Promise.reject(new TypeError('fetch failed'));
  const mailer = createResendMailer({ apiKey: 're_test', from: 'x@example.com', fetch });
  await expect(mailer.send(mail)).rejects.toThrow(MailError);
});

test('development prints the mail; tests keep it', async () => {
  const lines: string[] = [];
  await createConsoleMailer((text) => lines.push(text)).send(mail);
  expect(lines.join('')).toContain('Email to owner@example.com: Sign in\nCode 123456');

  const memory = createMemoryMailer();
  await memory.send(mail);
  expect(memory.sent).toEqual([mail]);
  memory.fail = true;
  await expect(memory.send(mail)).rejects.toThrow(MailError);
  expect(memory.sent).toHaveLength(1);
});
