// SPDX-License-Identifier: AGPL-3.0-only
// The lines of an item body for the inline editor (E4 F4.2 Behavior 8, docs/spikes/bidi-editor.md): paragraphs with
// their own direction, and the checklist lines of the F2.5 format (`- [ ] لبن`, `- [x] عيش`) that render as rows.

/**
 * Where one line of a body ends: the ends of a paragraph of Unicode (UAX #9), so a line is what the bidi algorithm
 * orders as one paragraph (`bodyDirections` of `@dawwen/i18n`). A body from Windows or a document keeps its breaks.
 */
// eslint-disable-next-line no-control-regex -- Unicode counts these control characters as ends of a paragraph.
const LINE_BREAK = /\r\n|[\n\r\u001C-\u001E\u0085\u2029]/gu;
/** `- [ ] label`, `* [x] label`; the space after `]` is optional only on an empty row. */
const CHECKLIST = /^([ \t]*[-*+] \[)([ xX])\](?: |$)/u;

export interface ChecklistMark {
  checked: boolean;
  /** UTF-16 offset of the label in the line: what the row's own input edits. */
  labelStart: number;
}

export interface BodyLine {
  /** 0-based, counted over every line, as `toggleChecklistLine(item_id, line_index)` counts them. */
  index: number;
  /** UTF-16 offsets in the body, without the break that ends the line. */
  start: number;
  end: number;
  text: string;
  /** The break after the line; '' on the last one. */
  separator: string;
  checklist?: ChecklistMark;
}

export type BodySegment =
  /** `start` and `end` are offsets in the body, like those of a line. */
  | { kind: 'prose'; start: number; end: number; lines: BodyLine[] }
  | { kind: 'checklist'; line: BodyLine & { checklist: ChecklistMark } };

export function bodyLines(body: string): BodyLine[] {
  const lines: BodyLine[] = [];
  let start = 0;
  for (const match of body.matchAll(LINE_BREAK)) {
    lines.push(lineOf(body, lines.length, start, match.index, match[0]));
    start = match.index + match[0].length;
  }
  lines.push(lineOf(body, lines.length, start, body.length, ''));
  return lines;
}

function lineOf(body: string, index: number, start: number, end: number, separator: string) {
  const text = body.slice(start, end);
  const mark = CHECKLIST.exec(text);
  const line: BodyLine = { index, start, end, text, separator };
  if (mark) {
    line.checklist = { checked: mark[2] !== ' ', labelStart: mark[0].length };
  }
  return line;
}

/**
 * The parts the editor renders: runs of prose lines go into one multi-line input each, so the system keeps the
 * caret, the selection and the direction of every paragraph; each checklist line is a row of its own.
 */
export function bodySegments(body: string): BodySegment[] {
  const segments: BodySegment[] = [];
  for (const line of bodyLines(body)) {
    const last = segments.at(-1);
    if (line.checklist)
      segments.push({ kind: 'checklist', line: { ...line, checklist: line.checklist } });
    else if (last?.kind === 'prose') {
      last.lines.push(line);
      last.end = line.end;
    } else segments.push({ kind: 'prose', start: line.start, end: line.end, lines: [line] });
  }
  return segments;
}

/** The body with the text of one segment replaced; offsets come from the segment, so the rest stays byte for byte. */
export function replaceSegment(body: string, segment: BodySegment, text: string): string {
  const { start, end } = segment.kind === 'prose' ? segment : segment.line;
  return body.slice(0, start) + text + body.slice(end);
}

/**
 * The label of a checklist row changed in its own input; the mark stays as it was written. A bare `- [ ]` gets its
 * space when a label comes, or `- [ ]milk` would read back as prose.
 */
export function replaceChecklistLabel(body: string, line: BodyLine, label: string): string {
  if (!line.checklist) return body;
  return (
    body.slice(0, line.start) +
    markOf(line.text, line.checklist.labelStart, label) +
    label +
    body.slice(line.end)
  );
}

/** Enter at the end of a row: the next line is an empty row with the same mark, unticked. */
export function insertChecklistRowAfter(body: string, line: BodyLine): string {
  if (!line.checklist) return body;
  const mark = markOf(line.text, line.checklist.labelStart, ' ').replace(/\[[xX]\]/u, '[ ]');
  const separator = line.separator || '\n';
  return body.slice(0, line.end) + separator + mark + body.slice(line.end);
}

function markOf(text: string, labelStart: number, label: string): string {
  const mark = text.slice(0, labelStart);
  return label === '' || mark.endsWith(' ') ? mark : `${mark} `;
}

/** Ticks or unticks the checklist line `index` and nothing else. A line that is not a checklist row stays. */
export function toggleChecklistText(body: string, index: number): string {
  const line = bodyLines(body)[index];
  if (!line?.checklist) return body;
  const at = line.start + line.text.indexOf('[') + 1;
  return body.slice(0, at) + (line.checklist.checked ? ' ' : 'x') + body.slice(at + 1);
}
