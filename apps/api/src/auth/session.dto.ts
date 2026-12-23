// SPDX-License-Identifier: AGPL-3.0-only
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** 256 bits as base64url. */
export const secretSchema = z.string().regex(/^[\w-]{43}$/);

export const sessionSchema = z
  .object({
    access_token: z.string().describe('JWT with aud=api, sent as `Authorization: Bearer`'),
    expires_in: z.int().describe('Seconds until the access token expires'),
    refresh_token: secretSchema
      .optional()
      .describe('Absent for the web app, which gets it as the cookie `__Host-dawwen_rt`'),
    device_id: z.uuid().describe('Send it at the next sign-in on this device'),
    user_id: z.uuid(),
    tenant_id: z.uuid(),
  })
  .meta({ id: 'Session' });

export class SessionDto extends createZodDto(sessionSchema) {}

export class RefreshDto extends createZodDto(
  z
    .strictObject({
      refresh_token: secretSchema
        .optional()
        .describe('Native and desktop apps. The web app sends the cookie instead.'),
    })
    .meta({ id: 'RefreshRequest' }),
) {}

export class WhoAmIDto extends createZodDto(
  z.object({ user_id: z.uuid(), tenant_id: z.uuid(), device_id: z.uuid() }).meta({ id: 'WhoAmI' }),
) {}
