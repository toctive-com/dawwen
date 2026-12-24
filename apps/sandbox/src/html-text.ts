// SPDX-License-Identifier: AGPL-3.0-only
// Reduces the HTML of a mail to plain text before it leaves the sandbox (02-architecture §8.1.2 item 5). The result is
// text, never markup: whoever shows it escapes it like any other text. One pass over the input, no regular expression
// that could backtrack, so a hostile mail costs time in proportion to its length.

/** Elements whose content is not text a person reads. */
const SKIPPED = new Set([
  'script',
  'style',
  'head',
  'title',
  'template',
  'noscript',
  'svg',
  'math',
  'iframe',
  'object',
  'select',
]);

/** Elements that start a new line. */
const BLOCKS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'dd',
  'div',
  'dl',
  'dt',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tr',
  'ul',
]);

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  shy: '',
  zwnj: '\u200c',
  zwj: '\u200d',
  lrm: '\u200e',
  rlm: '\u200f',
};

/** A character an entity may stand for: not a surrogate, not past Unicode, no control character but tab and newline. */
function fromCode(code: number): string {
  const valid =
    code <= 0x10ffff &&
    !(code >= 0xd800 && code <= 0xdfff) &&
    (code >= 0x20 || code === 0x09 || code === 0x0a) &&
    !(code >= 0x7f && code <= 0x9f);
  return valid ? String.fromCodePoint(code) : '';
}

/** Bounded alternatives only, so the engine never backtracks far. */
const ENTITY = /&(?:#x([0-9a-f]{1,6})|#([0-9]{1,7})|([a-z]{2,8}));/gi;

function decodeEntities(text: string): string {
  return text.replace(ENTITY, (entity, hex?: string, decimal?: string, name?: string) => {
    if (hex !== undefined) return fromCode(Number.parseInt(hex, 16));
    if (decimal !== undefined) return fromCode(Number.parseInt(decimal, 10));
    return NAMED[(name as string).toLowerCase()] ?? entity;
  });
}

/** A run of text between tags. Its line breaks are only spaces in HTML; the tags make the lines. */
const textOf = (raw: string) => decodeEntities(raw.replace(/[\r\n]+/g, ' '));

/** The tag name at `start` (just after `<` or `</`), in lower case. */
function tagName(lower: string, start: number): string {
  let end = start;
  while (end < lower.length && /[a-z0-9]/.test(lower[end] as string)) end += 1;
  return lower.slice(start, end);
}

/** Plain text of an HTML document, at most `maxLength` characters. */
export function htmlToText(html: string, maxLength = Number.POSITIVE_INFINITY): string {
  const lower = html.toLowerCase();
  const parts: string[] = [];
  let length = 0;
  /** Nothing but white space since the last line break. */
  let lineStart = true;
  const push = (text: string) => {
    parts.push(text);
    length += text.length;
    if (text === '\n') lineStart = true;
    else if (text.trim() !== '') lineStart = false;
  };
  let index = 0;
  while (index < html.length && length < maxLength) {
    const open = html.indexOf('<', index);
    if (open === -1) {
      push(textOf(html.slice(index)));
      break;
    }
    if (open > index) push(textOf(html.slice(index, open)));
    if (lower.startsWith('<!--', open)) {
      const end = lower.indexOf('-->', open + 4);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    const closing = html[open + 1] === '/';
    const name = tagName(lower, open + (closing ? 2 : 1));
    const end = html.indexOf('>', open + 1);
    if (end === -1) break;
    index = end + 1;
    if (name === '') continue;
    if (!closing && SKIPPED.has(name)) {
      const close = lower.indexOf(`</${name}`, index);
      const after = close === -1 ? -1 : lower.indexOf('>', close);
      index = after === -1 ? html.length : after + 1;
      continue;
    }
    if (name === 'br') push('\n');
    else if (BLOCKS.has(name)) {
      // The end of one block and the start of the next make one line break, not an empty line.
      if (!lineStart) push('\n');
      if (name === 'li' && !closing) push('- ');
    } else if (name === 'td' || name === 'th') push(' ');
  }
  return tidy(parts.join('')).slice(0, maxLength);
}

/** Collapses runs of spaces, keeps at most one empty line, and drops control characters. */
export function tidy(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex -- control characters are what it removes
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '')
      .replace(/[ \t\r\u00a0]+/g, ' ')
      // After the line above, a run of spaces is one space long, so this cannot backtrack.
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}
