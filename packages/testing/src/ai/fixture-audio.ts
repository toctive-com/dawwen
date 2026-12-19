// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from 'node:crypto';

const SAMPLE_RATE = 16_000;

/**
 * A short synthetic WAV (16 kHz, mono, 16-bit) whose quiet noise depends only on the name. Fixtures
 * use it in place of recordings, so no real voice is ever committed.
 */
export function fixtureAudio(name: string, seconds = 0.1): Uint8Array {
  const samples = Math.round(SAMPLE_RATE * seconds);
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(samples * 2, 40);
  const noise = createHash('sha256').update(name).digest();
  for (let i = 0; i < samples; i += 1) {
    wav.writeInt16LE(noise.readInt8(i % noise.length), 44 + i * 2);
  }
  return new Uint8Array(wav);
}
