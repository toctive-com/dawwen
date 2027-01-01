// SPDX-License-Identifier: AGPL-3.0-only
// Calling and messaging a person from their page (E4 F4.4 Behavior 5, T4.4-06): the phone's own apps through OS
// intents, `tel:` and `https://wa.me/<number>`. Dawwen sends nothing itself, and nothing goes through the server.
import { Linking } from 'react-native';

/** What `openContact` needs of `Linking`, so tests and other platforms can stand in for it. */
export interface Opener {
  openURL: (url: string) => Promise<unknown>;
}

/** The person's numbers, as the row holds them. */
export interface ContactNumbers {
  phone_e164: string | null;
  wa_id: string | null;
}

const E164 = /^\+[1-9][0-9]{6,14}$/;
const WA_ID = /^[1-9][0-9]{6,14}$/;

/** `tel:+201012345678`, or nothing without a number. Only an E.164 number, so a link never carries other text. */
export function callUrl({ phone_e164 }: Pick<ContactNumbers, 'phone_e164'>): string | null {
  return phone_e164 !== null && E164.test(phone_e164) ? `tel:${phone_e164}` : null;
}

/**
 * `https://wa.me/201012345678`: the WhatsApp id when the person wrote from WhatsApp (F9.4), else the phone. The web link
 * opens the app when it is there and WhatsApp's page in the browser when it is not, so it works on every platform.
 */
export function whatsappUrl({ phone_e164, wa_id }: ContactNumbers): string | null {
  if (wa_id !== null && WA_ID.test(wa_id)) return `https://wa.me/${wa_id}`;
  return phone_e164 !== null && E164.test(phone_e164)
    ? `https://wa.me/${phone_e164.slice(1)}`
    : null;
}

/**
 * Opens the link in the app that handles it. `false` when none does, such as `tel:` on a tablet or a computer without
 * a phone app: Android and iOS refuse the open then. No `canOpenURL` first: it needs the schemes listed in the
 * manifest and `Info.plist`, and answers "no" without them even where a phone app is there.
 */
export async function openContact(url: string, opener: Opener = Linking): Promise<boolean> {
  try {
    await opener.openURL(url);
    return true;
  } catch {
    return false;
  }
}
