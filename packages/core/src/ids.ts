// SPDX-License-Identifier: AGPL-3.0-only

export interface IdSource {
  now: () => number;
  /** Cryptographic random bytes: `crypto.getRandomValues` on servers and the web, expo-crypto in the app. */
  randomBytes: (length: number) => Uint8Array;
}

/**
 * Makes UUIDv7 ids (RFC 9562): unique on every device, and in the order in which this generator made them, also within
 * one millisecond and when the clock goes back.
 */
export function createIdGenerator({ now, randomBytes }: IdSource): () => string {
  let time = 0;
  let counter = 0;
  return () => {
    const bytes = randomBytes(10);
    const current = now();
    if (current > time) {
      time = current;
      // Half of the range, so there is room to count up.
      counter = (((bytes[8] ?? 0) << 8) | (bytes[9] ?? 0)) & 0x7ff;
    } else if (++counter > 0xfff) {
      time += 1;
      counter = 0;
    }
    const hex = [...bytes.slice(0, 8)].map((byte, index) =>
      (index === 0 ? (byte & 0x3f) | 0x80 : byte).toString(16).padStart(2, '0'),
    );
    const stamp = time.toString(16).padStart(12, '0');
    return [
      stamp.slice(0, 8),
      stamp.slice(8),
      `7${counter.toString(16).padStart(3, '0')}`,
      hex.slice(0, 2).join(''),
      hex.slice(2).join(''),
    ].join('-');
  };
}
