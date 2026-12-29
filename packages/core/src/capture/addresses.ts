// SPDX-License-Identifier: AGPL-3.0-only
// Links and e-mail addresses in a typed capture (E1 F1.3 "Inline tokens"): a sign inside one is never a token. Kept apart
// from the token parser so that the fast scan can be checked against the plain regex.

/**
 * Links and e-mail addresses: "https://x.com/#top", "www.x.com", "a.b@c.org". The scheme and the local part are bounded
 * (RFC 3986 schemes are short; RFC 5321 local parts are at most 64 characters), so each place is tried in bounded time.
 * Global: `matchAll` over it is the definition that `addressRanges` follows.
 */
export const ADDRESSES =
  /(?:[a-z][a-z0-9+.-]{0,31}:\/\/|www\.)[^\s<>"«»]+|[a-z0-9._%+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+/giu;

/** `ADDRESSES` tried at one place. */
const ADDRESS_AT = new RegExp(ADDRESSES.source, 'iuy');
/** What every address holds: the `@` of an e-mail, the `://` after a scheme or the `www.` it starts with. */
const ANCHOR = /@|:\/\/|www\./giu;
/**
 * How far before its anchor an address may start: the 64 characters of a local part before `@`. A scheme starts at
 * most 32 before its `://`, and `www.` is where its address starts.
 */
const ANCHOR_REACH = 64;

/**
 * The spans `[start, end)` of `ADDRESSES` in `text`, the same as `matchAll` gives. A place more than `ANCHOR_REACH`
 * before the next anchor starts none, so the regex is only tried near an anchor: a long text costs one search for
 * anchors, not up to a hundred regex steps per character (50,000 letters took ~100 ms that way).
 */
export function addressRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  let from = 0;
  for (;;) {
    ANCHOR.lastIndex = from;
    const anchor = ANCHOR.exec(text);
    if (anchor === null) return ranges;
    let next = anchor.index + 1;
    for (let at = Math.max(from, anchor.index - ANCHOR_REACH); at <= anchor.index; at += 1) {
      ADDRESS_AT.lastIndex = at;
      const match = ADDRESS_AT.exec(text);
      if (match === null) continue;
      ranges.push([at, at + match[0].length]);
      next = at + match[0].length;
      break;
    }
    from = next;
  }
}
