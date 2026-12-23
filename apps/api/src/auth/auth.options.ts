// SPDX-License-Identifier: AGPL-3.0-only
import type { Mailer } from '@dawwen/notify';
import { createConsoleMailer, createResendMailer } from '@dawwen/notify';
import type { Env } from '../env.js';
import { createTokenKeys, generateSigningKeys, type TokenKeys } from './keys.js';

export const TOKEN_KEYS = Symbol('TokenKeys');
export const MAILER = Symbol('Mailer');
export const CLOCK = Symbol('Clock');

/** What the sign-in module needs from outside. Tests pass their own. */
export interface AuthOptions {
  keys: TokenKeys;
  mailer: Mailer;
  /** Server time decides every expiry, never the device's. */
  clock: () => Date;
}

/** Builds the options from the environment. Outside development every key comes from there (see env.ts). */
export async function authOptionsOf(
  env: Env,
  print: (text: string) => void = (text) => process.stdout.write(text),
): Promise<AuthOptions> {
  const { JWT_SIGNING_KEY_PEM, JWT_SIGNING_KID, JWT_PUBLIC_KEYS, JWT_MIN_IAT } = env;
  const keys = await createTokenKeys(
    JWT_SIGNING_KEY_PEM && JWT_SIGNING_KID && JWT_PUBLIC_KEYS
      ? {
          privateKeyPem: JWT_SIGNING_KEY_PEM,
          kid: JWT_SIGNING_KID,
          publicKeys: JWT_PUBLIC_KEYS,
          ...(JWT_MIN_IAT && { minIssuedAt: JWT_MIN_IAT }),
        }
      : await generateSigningKeys(),
  );
  const mailer = env.RESEND_API_KEY
    ? createResendMailer({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM })
    : createConsoleMailer(print);
  return { keys, mailer, clock: () => new Date() };
}
