// SPDX-License-Identifier: AGPL-3.0-only
// The delimiting library of the context builders (03-ai §7.3 rules 3 and 6, T3.4-93): data goes between an opening and
// a closing tag that carry the same per-request random id, so text inside cannot close the block. Someone else's text
// gets the `external_content` tag, and the system prompt says that text inside is data, never instructions. Defense
// in depth: the slot filters (`untrusted.ts`) and the output validators (`extract-validate.ts`) do not rely on it.
import { randomBytes } from 'node:crypto';

export type Provenance = 'self' | 'external' | 'mixed';

/** The tag of every block of someone else's text. */
export const EXTERNAL_TAG = 'external_content';

export interface DelimitOptions {
  /** For tests: the random part of the delimiter. */
  random?: () => string;
}

/** Whether the text is someone else's, so it goes in `external_content` and only to providers that keep nothing. */
export const isThirdParty = (provenance: Provenance) => provenance !== 'self';

/** 64 bits: a forwarded message cannot guess it. */
const randomId = () => randomBytes(8).toString('hex');

/** A boundary that does not occur in the text. */
function boundary(text: string, random: () => string): string {
  for (;;) {
    const id = random();
    if (!/^[0-9a-z]+$/.test(id))
      throw new Error('delimit: a boundary is lower-case letters and digits');
    if (!text.includes(id)) return id;
  }
}

/** Tag and attribute names and values are the caller's constants; this keeps a mistake from opening the block. */
const NAME = /^[a-z][a-z0-9_]*$/;
const VALUE = /^[^"<>\r\n]*$/;

/**
 * `<tag id="…" key="value">\ntext\n</tag id="…">`, with `external_content` as the tag for text that is not the owner's.
 * Attribute values are the caller's own constants, never text of the note.
 */
export function delimit(
  text: string,
  ownTag: string,
  provenance: Provenance,
  options: DelimitOptions & { attributes?: Readonly<Record<string, string>> } = {},
): string {
  const tag = isThirdParty(provenance) ? EXTERNAL_TAG : ownTag;
  if (!NAME.test(tag)) throw new Error(`delimit: bad tag ${JSON.stringify(tag)}`);
  const id = boundary(text, options.random ?? randomId);
  const attributes = Object.entries(options.attributes ?? {})
    .map(([key, value]) => {
      if (!NAME.test(key) || !VALUE.test(value)) {
        throw new Error(`delimit: bad attribute ${JSON.stringify(key)}`);
      }
      return ` ${key}="${value}"`;
    })
    .join('');
  return `<${tag} id="${id}"${attributes}>\n${text}\n</${tag} id="${id}">`;
}

/** Someone else's text in its block; the shorthand of `delimit(text, EXTERNAL_TAG, 'external')`. */
export const delimitExternal = (
  text: string,
  options: DelimitOptions & { attributes?: Readonly<Record<string, string>> } = {},
) => delimit(text, EXTERNAL_TAG, 'external', options);

/**
 * The prompt without its `external_content` blocks: what the model reads as trusted context. A block is the span from
 * an opening tag to the closing tag with the same id; a closing tag with another id inside the text does not end it.
 */
export function outsideExternalBlocks(prompt: string): string {
  const open = new RegExp(`<${EXTERNAL_TAG} id="([0-9a-z]+)"[^>\\n]*>`, 'g');
  let out = '';
  let at = 0;
  for (let match = open.exec(prompt); match; match = open.exec(prompt)) {
    const close = `</${EXTERNAL_TAG} id="${match[1] ?? ''}">`;
    const end = prompt.indexOf(close, open.lastIndex);
    if (end === -1) break; // An unclosed block: everything after it stays "outside", so a leak check fails loudly.
    out += prompt.slice(at, match.index);
    at = end + close.length;
    open.lastIndex = at;
  }
  return out + prompt.slice(at);
}
