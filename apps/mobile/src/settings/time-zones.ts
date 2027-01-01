// SPDX-License-Identifier: AGPL-3.0-only
// Time zones for Language & region (F0.9, T0.9-02): the zone the device is in, the question «إنت مسافر؟ نغيّر التوقيت؟»
// when it differs from the owner's, and the zones the picker offers. The owner's zone never follows the device by itself:
// a trip of a day must not move every reminder.
import { isZone, offsetMinutes } from '@dawwen/core';

/** The IANA zone of this device, or `undefined` when the engine does not say or says something else. */
export function deviceZone(): string | undefined {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone && isZone(zone) ? zone : undefined;
  } catch {
    return undefined;
  }
}

export interface TravelFacts {
  /** The owner's zone, `user_settings.timezone`; `undefined` until the row is on the device. */
  ownerZone: string | undefined;
  device: string | undefined;
  /** The zone this device was last settled in (`local_kv.seen_zone`); null before the first run. */
  seen: string | null;
}

/** What the travel prompt does now: nothing, keep the device's zone as settled, or ask. */
export type TravelStep =
  { kind: 'none' } | { kind: 'settle'; zone: string } | { kind: 'ask'; from: string; to: string };

/**
 * Asks only when this device's own zone moved since it last settled, and the owner's zone is not already the new one.
 * Another device changing the owner's zone is no trip of this one, so two devices never ask each other back and forth.
 * The first run, with nothing seen yet, settles where the device is without asking.
 */
export function travelStep({ ownerZone, device, seen }: TravelFacts): TravelStep {
  if (!device) return { kind: 'none' };
  if (seen === null) return { kind: 'settle', zone: device };
  if (sameZone(seen, device)) return { kind: 'none' };
  // The device moved: wait for the account's zone before deciding.
  if (!ownerZone) return { kind: 'none' };
  if (sameZone(ownerZone, device)) return { kind: 'settle', zone: device };
  return { kind: 'ask', from: ownerZone, to: device };
}

/** Two names of one zone, such as `Asia/Calcutta` and `Asia/Kolkata` or `Egypt` and `Africa/Cairo`, are one zone. */
export function sameZone(a: string, b: string): boolean {
  return a === b || canonical(a) === canonical(b);
}

const canonical = (zone: string): string => {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return zone;
  }
};

/** The zones of the picker, for an owner in Egypt and those of the places he travels to most. */
export const ZONES: readonly string[] = [
  'Africa/Cairo',
  'Asia/Riyadh',
  'Asia/Dubai',
  'Asia/Kuwait',
  'Asia/Qatar',
  'Asia/Bahrain',
  'Asia/Muscat',
  'Asia/Amman',
  'Asia/Beirut',
  'Asia/Baghdad',
  'Asia/Jerusalem',
  'Africa/Khartoum',
  'Africa/Tripoli',
  'Africa/Tunis',
  'Africa/Algiers',
  'Africa/Casablanca',
  'Europe/Istanbul',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Rome',
  'Europe/Athens',
  'Europe/Moscow',
  'Asia/Karachi',
  'Asia/Kolkata',
  'Asia/Kuala_Lumpur',
  'Asia/Singapore',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Australia/Sydney',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'UTC',
];

/** The zones to offer: the owner's and the device's first, then the list, each zone once whatever its name. */
export function zoneChoices(ownerZone: string, device: string | undefined): string[] {
  const first = device ? [ownerZone, device] : [ownerZone];
  const choices: string[] = [];
  for (const zone of [...first, ...ZONES]) {
    if (isZone(zone) && !choices.some((chosen) => sameZone(chosen, zone))) choices.push(zone);
  }
  return choices;
}

/** The place of a zone as people read it: `America/New_York` → `New York`. */
export function cityOf(zone: string): string {
  return (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ');
}

/** `GMT+2`, `GMT-3:30` or `GMT` at `now`. `number` writes the digits the owner reads (D-062). */
export function offsetText(zone: string, now: Date, number: (value: number) => string): string {
  const minutes = offsetMinutes(now, zone);
  if (minutes === 0) return 'GMT';
  const sign = minutes > 0 ? '+' : '-';
  const hours = Math.floor(Math.abs(minutes) / 60);
  const rest = Math.abs(minutes) % 60;
  const tail = rest === 0 ? '' : `:${number(rest)}`;
  return `GMT${sign}${number(hours)}${tail}`;
}

/** Zones whose place or id holds every word of `query`, case and `_` ignored. */
export function filterZones(zones: readonly string[], query: string): string[] {
  const words = query.toLowerCase().replaceAll('_', ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...zones];
  return zones.filter((zone) => {
    const text = zone.toLowerCase().replaceAll('_', ' ');
    return words.every((word) => text.includes(word));
  });
}
