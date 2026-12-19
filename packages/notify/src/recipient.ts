// SPDX-License-Identifier: AGPL-3.0-only
import { schema, type Transaction } from '@dawwen/db';
import {
  createFormat,
  createI18n,
  type Format,
  type I18n,
  type I18nOptions,
  type Locale,
  type Numerals,
} from '@dawwen/i18n';
import { and, eq } from 'drizzle-orm';

/** How to write to one user. */
export interface Recipient {
  locale: Locale;
  numerals: Numerals;
  /** Null: no answer, so the wording is neutral (D-101). */
  gender: 'm' | 'f' | null;
  timeZone: string;
}

/**
 * Load it when the message is sent, not when it is queued: the user can change the language in between. A device can
 * have its own language. Undefined: no such user in this tenant.
 */
export async function loadRecipient(
  tx: Transaction,
  { userId, deviceId }: { userId: string; deviceId?: string },
): Promise<Recipient | undefined> {
  const { devices, user_settings } = schema;
  const [settings] = await tx
    .select({
      locale: user_settings.locale,
      numerals: user_settings.numerals,
      gender: user_settings.address_gender,
      timeZone: user_settings.timezone,
    })
    .from(user_settings)
    .where(eq(user_settings.user_id, userId));
  if (!settings || deviceId === undefined) return settings;
  const [device] = await tx
    .select({ locale: devices.locale })
    .from(devices)
    .where(and(eq(devices.id, deviceId), eq(devices.user_id, userId)));
  return { ...settings, locale: device?.locale ?? settings.locale };
}

/** Writes texts for one recipient. */
export interface Writer extends I18n {
  format: Format;
}

export function createWriter(
  { locale, numerals, gender, timeZone }: Recipient,
  onProblem?: I18nOptions['onProblem'],
): Writer {
  return {
    ...createI18n({
      locale,
      numerals,
      gender: gender ?? undefined,
      ...(onProblem && { onProblem }),
    }),
    format: createFormat({ locale, numerals, timeZone }),
  };
}
