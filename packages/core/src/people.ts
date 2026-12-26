// SPDX-License-Identifier: AGPL-3.0-only
// What a person may hold (E4 F4.4 "Fields"). The database checks the same limits (packages/db people.ts).
import { z } from 'zod';

/** `display_name` and `name_alt`, in characters. F4.4 gives no limit: this one fits a full Egyptian name with its kunya. */
export const PERSON_NAME_MAX = 100;
/** `person_workspaces.role_title`, such as "مدير الفرع": as long as a workspace name. */
export const ROLE_TITLE_MAX = 60;

/**
 * A phone number as E.164: "+" and up to 15 digits, the first not 0. Parsing what the user typed ("010 1234 5678",
 * region EG) is `normalizePhone` of T4.4-02; this only accepts its result.
 */
export const phoneE164Schema = z.string().regex(/^\+[1-9][0-9]{6,14}$/);

/** A WhatsApp id: the digits of the number, without "+" (F9.4). */
export const whatsappIdSchema = z.string().regex(/^[1-9][0-9]{6,14}$/);
