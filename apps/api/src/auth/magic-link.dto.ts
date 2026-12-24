// SPDX-License-Identifier: AGPL-3.0-only
import { devicePlatformSchema, formFactorSchema, localeSchema } from '@dawwen/core';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { secretSchema } from './session.dto.js';

const emailSchema = z.string().trim().max(254).pipe(z.email());

export class MagicLinkRequestDto extends createZodDto(
  z
    .strictObject({
      email: emailSchema,
      invite: z
        .string()
        .max(80)
        .optional()
        .describe(
          'An invite for this email, when sign-up needs one. Ignored for an existing account.',
        ),
      locale: localeSchema
        .optional()
        .describe('Language of the mail to an email that has no account yet. Default: ar.'),
    })
    .meta({ id: 'MagicLinkRequest' }),
) {}

export class MagicLinkSentDto extends createZodDto(
  z
    .object({
      nonce: secretSchema
        .optional()
        .describe(
          'Native and desktop apps keep it in memory and send it with the code or with the link opened on this device. The web app gets the cookie `__Host-dawwen_nonce` instead.',
        ),
    })
    .meta({ id: 'MagicLinkSent' }),
) {}

export const deviceSchema = z
  .strictObject({
    id: z.uuid().optional().describe('The device id of an earlier sign-in on this device'),
    platform: devicePlatformSchema,
    form_factor: formFactorSchema,
    app_version: z.string().max(40).optional(),
    locale: localeSchema,
  })
  .meta({ id: 'DeviceInput' });

export class MagicLinkVerifyDto extends createZodDto(
  z
    .strictObject({
      token: secretSchema
        .optional()
        .describe('From `#t=` of the link. Or send `email` and `code`.'),
      email: emailSchema.optional(),
      code: z
        .string()
        .regex(/^\d{6}$/)
        .optional(),
      nonce: secretSchema
        .optional()
        .describe('From the request, when this is the device that asked'),
      tenant_id: z
        .uuid()
        .optional()
        .describe('Only when the email has an account in several tenants'),
      device: deviceSchema,
    })
    .refine(
      ({ token, email, code }) =>
        token === undefined
          ? email !== undefined && code !== undefined
          : email === undefined && code === undefined,
      { message: 'either token, or email and code', path: ['token'] },
    )
    .meta({ id: 'MagicLinkVerify' }),
) {}
