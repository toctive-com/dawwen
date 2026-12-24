// SPDX-License-Identifier: AGPL-3.0-only
// What the tests do to the stack of infra/compose/compose.e2e.yml besides using the app: they add owners with the
// admin command of the API image, read the mails that the API prints in its log, and restart the API, whose sign-in
// limits are kept in memory. Only the Docker CLI: the stack runs the images of production.
import { execFile } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** The container of `api` in the project `dawwen-e2e`. */
const API_CONTAINER = 'dawwen-e2e-api-1';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

const docker = (...args: string[]) =>
  run('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** A new API process: no request counted against the limits of one address (20 mails an hour, 10 tries a minute). */
export async function restartApi(): Promise<void> {
  await docker('restart', API_CONTAINER);
  // The health check of the image, so this needs no certificate of `edge`.
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const { stdout } = await docker('inspect', '--format={{.State.Health.Status}}', API_CONTAINER);
    if (stdout.trim() === 'healthy') return;
    await setTimeout(250);
  }
  throw new Error(`${API_CONTAINER} is not healthy after a restart`);
}

/** The owner of a new tenant, through the command the operator runs on the server (`admin:bootstrap`). */
export async function addOwner(email: string, locale: 'ar' | 'en'): Promise<void> {
  const command = ['dist/cli.js', 'admin:bootstrap', `--email=${email}`, `--locale=${locale}`];
  await docker('exec', API_CONTAINER, '/nodejs/bin/node', ...command, '--timezone=Africa/Cairo');
}

/** Development prints every mail as `--- Email to <to>: <subject>`, the text and `---` (createConsoleMailer). */
const MAIL = /^--- Email to (\S+): ([^\n]*)\n([\s\S]*?)---$/gm;

/** The mails the API sent to `to`, oldest first. */
export async function mailsTo(to: string): Promise<Mail[]> {
  const { stdout } = await docker('logs', API_CONTAINER);
  return [...stdout.matchAll(MAIL)]
    .map(([, address = '', subject = '', text = '']) => ({ to: address, subject, text }))
    .filter((mail) => mail.to === to);
}
