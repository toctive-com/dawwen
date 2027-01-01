// SPDX-License-Identifier: AGPL-3.0-only
// Every route of the API, with the attack the cross-tenant suite sends to it (F0.4 AC 3, T0.4-11). A new route fails
// `security/route-fuzz.integration.test.ts` until it has an entry here. How to write one: docs/auth.md, "Security test
// suites". Keep each attack naming the victim's ids wherever the route takes an id.
import type { RouteFixture } from './fuzz.js';

/** A secret of the right shape (256 bits as base64url) that the server never issued. */
const UNKNOWN_SECRET = 'A'.repeat(43);

const base64url = (text: string) => Buffer.from(text).toString('base64url');
/** Client data for a challenge the server never issued. */
const clientData = (type: string) =>
  base64url(JSON.stringify({ type, challenge: UNKNOWN_SECRET, origin: 'https://example.com' }));

/** A WebAuthn registration of the right shape that no authenticator made. */
const madeUpRegistration = (seed: string) => ({
  id: base64url(seed),
  rawId: base64url(seed),
  type: 'public-key',
  clientExtensionResults: {},
  response: { clientDataJSON: clientData('webauthn.create'), attestationObject: base64url('none') },
});

/** A WebAuthn assertion of the right shape, naming `user` as its owner, that no authenticator signed. */
const madeUpAssertion = (user: string) => ({
  id: base64url(user),
  rawId: base64url(user),
  type: 'public-key',
  clientExtensionResults: {},
  response: {
    clientDataJSON: clientData('webauthn.get'),
    authenticatorData: base64url('made-up'),
    signature: base64url('made-up'),
    userHandle: Buffer.from(user.replaceAll('-', ''), 'hex').toString('base64url'),
  },
});

export const ROUTE_FIXTURES: Readonly<Record<string, RouteFixture>> = {
  'GET /healthz': {
    access: 'public',
    why: 'Liveness probe: answers `ok` and reads nothing.',
    attack: () => ({}),
    answers: [200],
  },
  'GET /.well-known/jwks.json': {
    access: 'public',
    why: 'The public keys that verify tokens; the same for everybody.',
    attack: () => ({}),
    answers: [200],
  },
  'POST /v1/auth/magic-link': {
    access: 'public',
    why: 'Asks for a sign-in mail; the answer is the same for every address (AC 5).',
    attack: ({ attacker }) => ({ payload: { email: attacker.email } }),
    answers: [202, 400],
  },
  'POST /v1/auth/magic-link/verify': {
    access: 'public',
    why: 'Signs in with an emailed link or code: the secret is the permission.',
    // The attacker's own valid code, aimed at the victim's tenant and device.
    attack: async ({ attacker, victim, signInCode }) => {
      const { code, nonce } = await signInCode(attacker);
      return {
        payload: {
          email: attacker.email,
          code,
          nonce,
          tenant_id: victim.tenant,
          device: {
            id: victim.session.device_id,
            platform: 'web',
            form_factor: 'web',
            locale: 'en',
          },
        },
      };
    },
    answers: [200, 400, 401],
  },
  'POST /v1/auth/refresh': {
    access: 'public',
    why: 'The refresh token is the credential; it is resolved only through `resolve_refresh`.',
    attack: () => ({ payload: { refresh_token: UNKNOWN_SECRET } }),
    answers: [400, 401],
  },
  'POST /v1/auth/logout': {
    access: 'public',
    why: 'Ends the sessions of the device of the refresh token in the body or cookie.',
    attack: () => ({ payload: { refresh_token: UNKNOWN_SECRET } }),
    answers: [204, 400, 401],
  },
  'POST /v1/auth/new-device/revoke': {
    access: 'public',
    why: 'The one tap of a new-device alert: its HMAC-signed token is the permission.',
    attack: ({ victim }) => ({
      payload: {
        token: `${victim.tenant}.${victim.session.device_id}.4102444800.${UNKNOWN_SECRET}`,
      },
    }),
    answers: [400, 401],
  },
  'GET /v1/auth/session': {
    access: 'session',
    // Answers only the claims of the caller's own token.
    attack: () => ({}),
    answers: [200],
  },
  'POST /v1/auth/step-up/email': {
    access: 'session',
    attack: () => ({ payload: {} }),
    answers: [204, 400, 429],
  },
  'POST /v1/auth/step-up/email/verify': {
    access: 'session',
    attack: () => ({ payload: { code: '000000' } }),
    answers: [400, 429],
  },
  'PATCH /v1/devices/current': {
    access: 'session',
    // Changes the caller's own device, from the session; it takes no id, so there is nothing of the victim to name.
    attack: () => ({ payload: { locale: 'en' } }),
    answers: [204],
  },
  'GET /v1/devices': {
    access: 'session',
    // Lists the caller's own devices, from the session; it takes no id, so there is nothing of the victim to name.
    attack: () => ({}),
    answers: [200],
  },
  'DELETE /v1/devices/:id': {
    access: 'session',
    // A victim's device and an unknown id are both 404: the revoke looks only among the caller's devices.
    attack: ({ victim }) => ({ params: { id: victim.session.device_id } }),
  },
  'GET /v1/ai/models': {
    access: 'session',
    // The catalog is the same for every tenant, and the caller's role is read from its own session.
    attack: () => ({ query: { task: 'extract.items' } }),
    answers: [200],
  },
  'GET /v1/ai/config': {
    access: 'session',
    // Reads the caller's own tenant from the session; it takes no id, so there is nothing of the victim to name.
    attack: () => ({}),
    answers: [200],
  },
  'PUT /v1/ai/config': {
    access: 'session',
    // Writes the caller's own tenant from the session; the row id is derived on the server, never taken from the body.
    attack: () => ({ payload: { task_key: 'extract.items' } }),
    answers: [200],
  },
  'GET /v1/ai/samples': {
    access: 'session',
    // Made-up samples, the same for every tenant; the caller's role is read from its own session.
    attack: () => ({ query: { task: 'text.cleanup' } }),
    answers: [200],
  },
  'POST /v1/ai/try': {
    access: 'session',
    // Reads the caller's own tenant layer from the session; the body names a sample and a model, never an id of a
    // tenant. The suite's app has no AI key, so the run never starts.
    attack: () => ({
      payload: { task_key: 'text.cleanup', model: 'test/none', sample_id: 'cleanup-fillers' },
    }),
    answers: [503],
  },
  'GET /v1/ai/speech-providers': {
    access: 'session',
    // Reads the caller's own tenant from the session; a provider is a fixed name, never an id of the victim.
    attack: () => ({}),
    answers: [200],
  },
  'PUT /v1/ai/speech-providers/:provider': {
    access: 'session',
    // Writes the caller's own settings row, found from the session.
    attack: () => ({
      params: { provider: 'azure' },
      payload: { enabled: true, region: 'westeurope' },
    }),
    answers: [200],
  },
  'PUT /v1/ai/speech-providers/:provider/key': {
    access: 'session',
    // The key lands in the caller's own tenant; this stack has no master key, so it is refused before any write.
    attack: () => ({ params: { provider: 'google' }, payload: { key: 'made-up-speech-key' } }),
    answers: [200, 503],
  },
  'DELETE /v1/ai/speech-providers/:provider/key': {
    access: 'session',
    // Deletes only the caller's own key, found by kind in its own tenant.
    attack: () => ({ params: { provider: 'google' } }),
    answers: [200],
  },
  'POST /v1/ai/speech-providers/:provider/test': {
    access: 'session',
    // Opens only the caller's own key; without a master key (or a key) nothing is called.
    attack: () => ({ params: { provider: 'google' } }),
    answers: [400, 503],
  },
  'GET /v1/search': {
    access: 'session',
    // The words of the victim's item, in its workspace: the tenant comes from the session, so nothing is found.
    attack: ({ victimIds }) => ({
      query: { q: 'victim item title', workspace_id: victimIds[0] ?? '' },
    }),
    answers: [200],
  },
  'GET /v1/sync/token': {
    access: 'session',
    // Signs the claims of the caller's own session; it takes no id, so there is nothing of the victim to name.
    attack: () => ({ headers: { 'x-dawwen-build': 'web-1' } }),
    answers: [200],
  },
  'POST /v1/auth/passkey/register/options': {
    access: 'session',
    // The attacker has no fresh step-up, so it is refused before anything is issued.
    attack: () => ({ payload: {} }),
    answers: [403],
  },
  'POST /v1/auth/passkey/register/verify': {
    access: 'session',
    attack: ({ victim }) => ({
      payload: { credential: madeUpRegistration(victim.session.device_id) },
    }),
    answers: [403],
  },
  'POST /v1/auth/passkey/authenticate/options': {
    access: 'public',
    why: 'A challenge for a passkey sign-in, before the tenant is known; it names no account.',
    attack: () => ({ payload: {} }),
    answers: [200],
  },
  'POST /v1/auth/passkey/authenticate/verify': {
    access: 'public',
    why: 'Signs in with a passkey assertion: the signature over a single-use challenge is the permission.',
    // A credential id and user handle of the victim's shape, signed by nobody.
    attack: ({ victim }) => ({
      payload: {
        credential: madeUpAssertion(victim.user),
        device: { id: victim.session.device_id, platform: 'web', form_factor: 'web', locale: 'en' },
      },
    }),
    answers: [401],
  },
  'POST /v1/auth/step-up/passkey/options': {
    access: 'session',
    // The attacker has no passkey.
    attack: () => ({ payload: {} }),
    answers: [403],
  },
  'POST /v1/auth/step-up/passkey/verify': {
    access: 'session',
    attack: ({ victim }) => ({ payload: { credential: madeUpAssertion(victim.user) } }),
    answers: [400],
  },
  'GET /v1/auth/passkeys': {
    access: 'session',
    // Lists only the caller's own passkeys.
    attack: () => ({}),
    answers: [200],
  },
  'DELETE /v1/auth/passkeys/:id': {
    access: 'session',
    // Level 2 first: without it, a victim's id and an unknown id are refused alike.
    attack: ({ victimIds }) => ({ params: { id: victimIds[0] ?? '' } }),
    answers: [403],
  },
  'POST /v1/sync/upload': {
    access: 'session',
    // A command with the id of one of the victim's rows, sent as the victim's device. One outcome per command, so a
    // refusal is a 200 whose outcome must say nothing about the victim.
    attack: ({ victim, victimIds }) => ({
      headers: { 'x-dawwen-build': 'web-1' },
      payload: {
        sent_at: '2026-12-23T09:30:00.000Z',
        commands: [
          {
            id: victimIds[0] ?? victim.user,
            name: 'settings.update',
            v: 1,
            args: { group: 'general', patch: { numerals: 'latn' } },
            client_seq: 1,
            issued_at: '2026-12-23T09:00:00.000Z',
            device_id: victim.session.device_id,
            build_id: 'web-1',
          },
        ],
      },
    }),
    answers: [200, 400],
    oracle:
      'Command ids are global primary keys of sync_commands: an id that exists in another tenant is refused as E_ALREADY_EXISTS where an unknown id is applied. Accepted: the ids are random UUIDv7 that a device makes, and nothing of the other row is shown.',
  },
};
