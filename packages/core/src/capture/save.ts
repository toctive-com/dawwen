// SPDX-License-Identifier: AGPL-3.0-only
// What Save of the quick-capture sheet writes (E1 F1.3, T1.3-04). "افهمها" (AI) is one `capture.create` of the text,
// verbatim, which the pipeline understands; with "ده كلام حد تاني" the text is an `external` part instead, and the
// server derives `provenance` (D-027). "ملاحظة بس" (plain) is an `items.create` of a note at once, no AI: the inline
// tokens become its tags, people and priority, and are locked (§3.4 rule 6). New tags are made first with `tags.create`,
// so that the server can merge one that another device made offline (§3.4 rule 11). Pure: the caller gives what the
// device holds and issues the commands, in this order.
import { ITEM_TITLE_MAX } from '../items.js';
import { NEW_ITEM_SORT_KEY } from '../items/create.js';
import { type KnownTag, type NewTag, tagsOfHashtags } from '../tags/hashtags.js';
import { type AutocompleteIndex, suggest } from './autocomplete.js';
import { type InlineToken, parseInlineTokens } from './inline-tokens.js';

export type QuickCaptureMode = 'ai' | 'plain';

/** What the sheet holds when Save is pressed: the field's text, never a draft (F1.3 "Edge cases"). */
export interface QuickCaptureInput {
  text: string;
  mode: QuickCaptureMode;
  /** "ده كلام حد تاني". */
  isExternal: boolean;
  /** The pill: `workspace_hint_id` in AI mode (null: Dawwen decides), the note's workspace in plain mode. */
  workspaceId: string | null;
}

/** What the device holds that a plain note needs. */
export interface PlainNoteScope {
  tags: readonly KnownTag[];
  /** People, their names and aliases (T1.3-03): an `@handle` is a person when exactly one has it as a whole name. */
  index: AutocompleteIndex;
}

/** The arguments of `capture.create` for a typed capture. */
export interface TextCaptureArgs {
  id: string;
  source: 'app_text';
  kind: 'text';
  recorded_at: string;
  raw_text?: string;
  parts?: { ix: number; role: 'external'; text: string }[];
  workspace_hint_id: string | null;
}

/** The arguments of `items.create` for a plain note. */
export interface PlainNoteArgs {
  id: string;
  workspace_id: string;
  type: 'note';
  title: string;
  body: string;
  priority?: 1 | 2 | 3 | 4;
  tag_ids?: string[];
  person_ids?: string[];
  sort_key: string;
  /** "ده كلام حد تاني": the server marks the title and body as external text (§9.3 rule 2a). */
  external?: true;
}

export type QuickCaptureSave =
  | { kind: 'capture'; capture: TextCaptureArgs }
  | { kind: 'note'; createTags: NewTag[]; note: PlainNoteArgs };

interface SaveEnvironment {
  now: Date;
  /** A new id of the device (UUIDv7). */
  newId: () => string;
}

/** The capture of "افهمها": the text verbatim, Franco and tokens included, for the pipeline to parse again. */
export function textCaptureArgs(
  { text, isExternal, workspaceId }: Omit<QuickCaptureInput, 'mode'>,
  { now, newId }: SaveEnvironment,
): TextCaptureArgs {
  return {
    id: newId(),
    source: 'app_text',
    kind: 'text',
    recorded_at: now.toISOString(),
    ...(isExternal ? { parts: [{ ix: 0, role: 'external', text }] } : { raw_text: text }),
    workspace_hint_id: workspaceId,
  };
}

/**
 * The person of an `@handle`: the only one whose whole name or alias it is, in the note's workspace.
 * TODO(T2.6-02): once the alias provenance gate lands (PR #229), count only trusted aliases (`isTrustedAlias`), so an
 * unconfirmed alias from external text cannot link a person.
 */
export function personOfHandle(
  index: AutocompleteIndex,
  handle: string,
  workspaceId: string | null,
): string | null {
  const exact = suggest(index, { kind: 'person', query: handle, workspaceId, limit: 2 }).filter(
    ({ tier }) => tier === 'exact',
  );
  return exact.length === 1 && exact[0] ? exact[0].entity.id : null;
}

/** Spaces left where a token was taken out: one between words, none at the ends of a line. */
const tidy = (line: string): string => line.replace(/[ \t\u00a0]{2,}/gu, ' ').trim();

/**
 * The title and the body of a note: the first line with text is the title, the rest the body. The tokens that became
 * fields are taken out; an `@handle` that no person has stays, so the name is not lost. A first line longer than a title
 * may be goes on in the body.
 */
export function noteText(
  text: string,
  removed: readonly Pick<InlineToken, 'start' | 'end'>[],
): { title: string; body: string } {
  let kept = text;
  for (const { start, end } of [...removed].sort((a, b) => b.start - a.start)) {
    kept = kept.slice(0, start) + kept.slice(end);
  }
  const lines = kept.split(/\r?\n/u).map(tidy);
  const first = lines.findIndex((line) => line !== '');
  // Only tokens: the text as typed is the title, so the note is not empty.
  if (first === -1) return { title: [...tidy(text)].slice(0, ITEM_TITLE_MAX).join(''), body: '' };
  const head = [...(lines[first] ?? '')];
  const overflow = head.slice(ITEM_TITLE_MAX).join('');
  // The empty lines at the ends of the body go, by a scan: a pattern such as /\n+$/ backtracks on many newlines.
  let end = lines.length;
  while (end > first + 1 && lines[end - 1] === '') end -= 1;
  let start = first + 1;
  while (start < end && lines[start] === '') start += 1;
  const rest = lines.slice(start, end).join('\n');
  return {
    title: head.slice(0, ITEM_TITLE_MAX).join(''),
    body: [overflow, rest].filter((part) => part !== '').join('\n'),
  };
}

/** The note of "ملاحظة بس", and the tags to make before it. */
export function plainNoteArgs(
  { text, workspaceId, isExternal }: { text: string; workspaceId: string; isExternal: boolean },
  { tags, index }: PlainNoteScope,
  { newId }: Pick<SaveEnvironment, 'newId'>,
): { createTags: NewTag[]; note: PlainNoteArgs } {
  const id = newId();
  const parsed = parseInlineTokens(text);
  const hashtags = tagsOfHashtags(parsed.tags, { workspaceId, tags, newId });
  // One lookup per handle, compared after its fold: "@7assan" and "@7Assan" are one person.
  const personByNorm = new Map<string, string | null>();
  for (const token of parsed.tokens) {
    if (token.kind === 'person' && !personByNorm.has(token.norm)) {
      personByNorm.set(token.norm, personOfHandle(index, token.handle, workspaceId));
    }
  }
  const removed = parsed.tokens.filter(
    (token) => token.kind !== 'person' || (personByNorm.get(token.norm) ?? null) !== null,
  );
  const personIds = [
    ...new Set([...personByNorm.values()].filter((one): one is string => one !== null)),
  ];
  return {
    createTags: hashtags.create,
    note: {
      id,
      workspace_id: workspaceId,
      type: 'note',
      ...noteText(text, removed),
      ...(parsed.priority === null ? {} : { priority: parsed.priority }),
      ...(hashtags.tagIds.length > 0 ? { tag_ids: hashtags.tagIds } : {}),
      ...(personIds.length > 0 ? { person_ids: personIds } : {}),
      sort_key: NEW_ITEM_SORT_KEY,
      ...(isExternal ? { external: true as const } : {}),
    },
  };
}

/** What Save writes for what the sheet holds. A plain note needs its workspace: Save stays off without one. */
export function quickCaptureSave(
  input: QuickCaptureInput,
  scope: PlainNoteScope,
  environment: SaveEnvironment,
): QuickCaptureSave {
  if (input.mode === 'ai') return { kind: 'capture', capture: textCaptureArgs(input, environment) };
  if (input.workspaceId === null) throw new TypeError('A plain note needs its workspace');
  return {
    kind: 'note',
    ...plainNoteArgs(
      { text: input.text, workspaceId: input.workspaceId, isExternal: input.isExternal },
      scope,
      environment,
    ),
  };
}
