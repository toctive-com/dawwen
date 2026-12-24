// SPDX-License-Identifier: AGPL-3.0-only
// The WebAuthn JSON of the browser (`PublicKeyCredential.toJSON()`, @simplewebauthn/browser), bounded in size. The
// library checks what the values mean; this only refuses what no authenticator sends.
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { deviceSchema } from './magic-link.dto.js';

/** Base64url without padding. A credential id is at most 1023 bytes; attestation objects are larger. */
const base64url = (bytes: number) =>
  z
    .string()
    .max(Math.ceil((bytes * 4) / 3))
    .regex(/^[\w-]*$/);

const transportSchema = z.enum(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb']);

const descriptorSchema = z.object({
  id: z.string(),
  type: z.string().describe('public-key'),
  transports: z.array(z.string()).optional(),
});

const credentialBase = {
  id: base64url(1023),
  rawId: base64url(1023),
  type: z.literal('public-key'),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  clientExtensionResults: z.record(z.string(), z.unknown()),
};

export const registrationResponseSchema = z
  .object({
    ...credentialBase,
    response: z.object({
      clientDataJSON: base64url(4096),
      attestationObject: base64url(16_384),
      authenticatorData: base64url(16_384).optional(),
      transports: z.array(transportSchema).max(8).optional(),
      publicKeyAlgorithm: z.int().optional(),
      publicKey: base64url(4096).optional(),
    }),
  })
  .meta({ id: 'PasskeyRegistrationResponse' });

export const authenticationResponseSchema = z
  .object({
    ...credentialBase,
    response: z.object({
      clientDataJSON: base64url(4096),
      authenticatorData: base64url(4096),
      signature: base64url(1024),
      userHandle: base64url(64).optional(),
    }),
  })
  .meta({ id: 'PasskeyAuthenticationResponse' });

export class PasskeyCreationOptionsDto extends createZodDto(
  z
    .object({
      challenge: z.string(),
      rp: z.object({ id: z.string().optional(), name: z.string() }),
      user: z.object({ id: z.string(), name: z.string(), displayName: z.string() }),
      pubKeyCredParams: z.array(z.object({ alg: z.int(), type: z.string() })),
      timeout: z.int().optional(),
      excludeCredentials: z.array(descriptorSchema).optional(),
      authenticatorSelection: z.unknown().optional(),
      attestation: z.string().optional(),
      extensions: z.unknown().optional(),
      hints: z.array(z.string()).optional(),
    })
    .describe('Pass to navigator.credentials.create() (PublicKeyCredentialCreationOptionsJSON)')
    .meta({ id: 'PasskeyCreationOptions' }),
) {}

export class PasskeyRequestOptionsDto extends createZodDto(
  z
    .object({
      challenge: z.string(),
      rpId: z.string().optional(),
      timeout: z.int().optional(),
      allowCredentials: z.array(descriptorSchema).optional(),
      userVerification: z.string().optional(),
      extensions: z.unknown().optional(),
      hints: z.array(z.string()).optional(),
    })
    .describe('Pass to navigator.credentials.get() (PublicKeyCredentialRequestOptionsJSON)')
    .meta({ id: 'PasskeyRequestOptions' }),
) {}

export class PasskeyRegisterDto extends createZodDto(
  z
    .strictObject({
      credential: registrationResponseSchema,
      name: z
        .string()
        .trim()
        .min(1)
        .max(60)
        .optional()
        .describe('How the owner recognises it, such as the device it was made on'),
    })
    .meta({ id: 'PasskeyRegister' }),
) {}

export class PasskeySignInDto extends createZodDto(
  z
    .strictObject({ credential: authenticationResponseSchema, device: deviceSchema })
    .meta({ id: 'PasskeySignIn' }),
) {}

export class PasskeyAssertionDto extends createZodDto(
  z.strictObject({ credential: authenticationResponseSchema }).meta({ id: 'PasskeyAssertion' }),
) {}

const passkeySchema = z
  .object({
    id: z.uuid(),
    name: z.string().nullable(),
    created_at: z.iso.datetime(),
    last_used_at: z.iso.datetime().nullable(),
  })
  .meta({ id: 'Passkey' });

export class PasskeyDto extends createZodDto(passkeySchema) {}

export class PasskeyListDto extends createZodDto(
  z.object({ passkeys: z.array(passkeySchema) }).meta({ id: 'PasskeyList' }),
) {}
