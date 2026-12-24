// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import { type AuthDatabase, createAuthDatabase } from '@dawwen/db';
import type { Mailer } from '@dawwen/notify';
import { createConsoleMailer, createResendMailer } from '@dawwen/notify';
import type { Logger } from '@dawwen/observability';
import { type Env, passkeyPartyOf } from '../env.js';
import type { SignupMode } from './accounts.js';
import type { PasskeyParty } from './passkeys.js';
import type { SecurityPushes } from './push.js';
import { createTokenKeys, generateSigningKeys, type TokenKeys } from './keys.js';

export const TOKEN_KEYS = Symbol('TokenKeys');
export const MAILER = Symbol('Mailer');
export const CLOCK = Symbol('Clock');
export const WEB_ORIGIN = Symbol('WebOrigin');
export const AUTH_DATABASE = Symbol('AuthDatabase');

/** The budget of connections is in 02-architecture §8.1.1. */
const AUTH_CONNECTIONS = 3;

/** What the sign-in module needs from outside. Tests pass their own. */
export interface AuthOptions {
  keys: TokenKeys;
  mailer: Mailer;
  /** Server time decides every expiry, never the device's. */
  clock: () => Date;
  /** Connected as `dawwen_auth`. */
  db: AuthDatabase;
  /** The only origin whose requests may use the refresh cookie. */
  webOrigin: string;
  /** Key of the hashes of emails and addresses in the security trail, and of invites. */
  hashKey: Uint8Array;
  /** Who may create an account by email. `closed` when absent. */
  signupMode?: SignupMode | undefined;
  /** The relying party of passkeys. Default: the host of `webOrigin`, for that origin. */
  passkeyParty?: PasskeyParty | undefined;
  /** Security pushes to the owner's devices. None are delivered until F4.3. */
  pushes?: SecurityPushes | undefined;
  log?: Logger | undefined;
}

/** Builds the options from the environment. Outside development every key comes from there (see env.ts). */
export async function authOptionsOf(
  env: Env,
  log?: Logger,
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
  const db = createAuthDatabase(env.AUTH_DATABASE_URL, {
    max: AUTH_CONNECTIONS,
    onError: (error) => log?.warn('Idle database connection failed', { error }),
  });
  return {
    keys,
    mailer,
    clock: () => new Date(),
    db,
    webOrigin: env.WEB_ORIGIN,
    // Development only: hashes then differ after each start. env.ts requires the key elsewhere.
    hashKey: env.AUTH_HASH_KEY ?? randomBytes(32),
    signupMode: env.DAWWEN_SIGNUP_MODE,
    passkeyParty: passkeyPartyOf(env),
    log,
  };
}
