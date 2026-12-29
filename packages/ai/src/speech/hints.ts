// SPDX-License-Identifier: AGPL-3.0-only
// What every speech adapter does to a request before it leaves: the audio's bytes, and the keyterms and previous text
// made safe to send (F2.1 Behavior 3, 03-ai §3.3 item 3, §7.3 rule 3).
import type { AudioRef } from './stt.js';

/** F2.1 Behavior 3. */
export const MAX_KEYTERMS = 100;
/** Longer is not a name or a term but text, which has no place in a list of spelling hints. */
export const MAX_KEYTERM_CHARS = 64;
/** The chunker sends about 200 characters (03-ai §3.3 item 3); more is cut from the start. */
export const MAX_CONTEXT_CHARS = 400;

/** Reads an `AudioRef` given by object key. */
export type ReadAudio = (key: string, signal: AbortSignal) => Promise<Uint8Array>;

/** The bytes of the audio; an object key is read with the adapter's reader. */
export async function audioBytes(
  audio: AudioRef,
  readAudio: ReadAudio | undefined,
  adapter: string,
  signal: AbortSignal,
): Promise<Uint8Array> {
  if ('data' in audio) return audio.data;
  if (!readAudio) throw new Error(`${adapter}: no reader for audio given by object key`);
  return readAudio(audio.key, signal);
}

/** One line of plain text: no markup that could close a block, no control characters, single spaces. */
const flatten = (text: string) =>
  text
    .replace(/[<>\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** At most 100 distinct short terms, in the caller's order (the strongest first). */
export function cleanKeyterms(terms: readonly string[]): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const term of terms) {
    const clean = flatten(term);
    const key = clean.toLowerCase();
    if (!clean || clean.length > MAX_KEYTERM_CHARS || seen.has(key)) continue;
    seen.add(key);
    kept.push(clean);
    if (kept.length === MAX_KEYTERMS) break;
  }
  return kept;
}

/** The end of the previous chunk's transcript, at most `MAX_CONTEXT_CHARS`, cut at a space. */
export function cleanContext(text: string | undefined): string {
  const clean = flatten(text ?? '');
  if (clean.length <= MAX_CONTEXT_CHARS) return clean;
  const tail = clean.slice(-MAX_CONTEXT_CHARS);
  const space = tail.indexOf(' ');
  return space === -1 ? tail : tail.slice(space + 1);
}
