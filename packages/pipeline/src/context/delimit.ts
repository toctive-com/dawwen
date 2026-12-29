// SPDX-License-Identifier: AGPL-3.0-only
// The data block of a prompt (03-ai §7.3 rules 3 and 6): the text goes between an opening and a closing tag that carry
// the same random id, so text inside cannot close the block. Someone else's text gets the `external_content` tag.
// The shared library of T3.4-93 replaces this when it lands.
import { randomBytes } from 'node:crypto';

export type Provenance = 'self' | 'external' | 'mixed';

export interface DelimitOptions {
  /** For tests: the random part of the delimiter. */
  random?: () => string;
}

/** Whether the text is someone else's, so it goes in `external_content` and only to providers that keep nothing. */
export const isThirdParty = (provenance: Provenance) => provenance !== 'self';

/** A boundary that does not occur in the text. */
function boundary(text: string, random: () => string): string {
  for (;;) {
    const id = random();
    if (!text.includes(id)) return id;
  }
}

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
  const tag = isThirdParty(provenance) ? 'external_content' : ownTag;
  const id = boundary(text, options.random ?? (() => randomBytes(8).toString('hex')));
  const attributes = Object.entries(options.attributes ?? {})
    .map(([key, value]) => ` ${key}="${value}"`)
    .join('');
  return `<${tag} id="${id}"${attributes}>\n${text}\n</${tag} id="${id}">`;
}
