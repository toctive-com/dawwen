// SPDX-License-Identifier: AGPL-3.0-only
// «بلّغ عن مشكلة» (E0 F0.9 Behavior "Report a problem", T0.9-16, AC 10). The repository is public (D-006), so the GitHub
// issue draft carries ids only and never any content of the owner: each field has a closed format, anything else is
// dropped, and the transcript has no way in. The private note in Dawwen uses the same ids and may add the transcript,
// because it stays in the owner's own data.
import { z } from 'zod';
import { CAPTURE_FAILURE_CODES, CAPTURE_PROCESSING_STATES } from '../capture/processing.js';

export const REPORT_REPOSITORY_URL = 'https://github.com/toctive-com/dawwen';
/** The issue form `.github/ISSUE_TEMPLATE/dogfood-capture.yml` and the tag of the private note. */
export const DOGFOOD_TEMPLATE = 'dogfood-capture.yml';
export const DOGFOOD_TAG = 'dogfood-capture';

/**
 * The ids a report may carry. Every value is an id, a version or a value of a closed list: nothing the owner said or
 * typed fits these formats, so it cannot reach the public draft even by mistake.
 */
const reportIdsShape = {
  capture_id: z.uuid().transform((id) => id.toLowerCase()),
  app_version: z.string().regex(/^[0-9][0-9A-Za-z.+-]{0,39}$/),
  platform: z.enum(['ios', 'android', 'web', 'windows', 'macos', 'linux']),
  os_version: z.string().regex(/^[0-9][0-9A-Za-z._-]{0,31}$/),
  form_factor: z.enum(['phone', 'tablet', 'desktop', 'web']),
  locale: z.enum(['ar', 'en']),
  sync_state: z.enum(['synced', 'syncing', 'offline', 'error']),
  sync_pending: z.number().int().min(0).max(1_000_000),
  pipeline_state: z.enum(CAPTURE_PROCESSING_STATES),
  failure_code: z.enum(CAPTURE_FAILURE_CODES as [string, ...string[]]),
} as const;

export type ReportIdKey = keyof typeof reportIdsShape;
export type ReportIds = { [K in ReportIdKey]?: z.output<(typeof reportIdsShape)[K]> };

/** In the order the draft lists them; also the ids of the fields of the issue form. */
export const REPORT_ID_KEYS = Object.freeze(Object.keys(reportIdsShape) as ReportIdKey[]);

/** Keeps the known keys whose value has the right format; drops everything else, also keys that are not ids. */
export function reportIdsOf(input: Readonly<Record<string, unknown>>): ReportIds {
  const ids: Record<string, unknown> = {};
  for (const key of REPORT_ID_KEYS) {
    if (!Object.hasOwn(input, key)) continue;
    const parsed = reportIdsShape[key].safeParse(input[key]);
    if (parsed.success) ids[key] = parsed.data;
  }
  return ids;
}

/** One `key: value` line per id, in a fixed order. */
export function reportIdLines(ids: ReportIds): string[] {
  const clean = reportIdsOf(ids);
  return REPORT_ID_KEYS.flatMap((key) =>
    clean[key] === undefined ? [] : [`${key}: ${String(clean[key])}`],
  );
}

/** GitHub cuts long addresses; the free text is the only part that can be long. */
const MAX_DETAILS = 1500;

/**
 * The address of a new `dogfood-capture` issue with the ids filled in. It opens the form in the browser and sends
 * nothing: the owner reads it and submits it there, or not. The transcript is not a parameter, on purpose.
 * `details` is what the owner typed in the sheet for this report (F0.9: "free text from the owner is added in either
 * case"); the sheet says the issue is public before it is typed.
 */
export function githubIssueDraftUrl(ids: ReportIds, details = ''): string {
  const clean = reportIdsOf(ids);
  const text = details.trim().slice(0, MAX_DETAILS);
  const params: [string, string][] = [
    ['template', DOGFOOD_TEMPLATE],
    ['title', clean.capture_id ? `dogfood: capture ${clean.capture_id}` : 'dogfood: '],
    ['ids', reportIdLines(clean).join('\n')],
    ...(text ? [['what', text] as [string, string]] : []),
  ];
  // By hand: core has no DOM types, and React Native's `URLSearchParams` cannot serialise.
  const query = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `${REPORT_REPOSITORY_URL}/issues/new?${query}`;
}

export interface DogfoodNoteDraft {
  /** Plain text of the note item in the Inbox, with no workspace. */
  body: string;
  tags: readonly [typeof DOGFOOD_TAG];
}

/**
 * The private note of the second destination: the same ids, the owner's text and, only when ticked, the transcript.
 * Saving it needs an item-creating command on the device, which does not exist yet (see the T0.9-16 tracker note).
 */
export function dogfoodNoteDraft(
  ids: ReportIds,
  {
    details = '',
    transcript,
    includeTranscript = false,
  }: {
    details?: string;
    transcript?: string | null;
    includeTranscript?: boolean;
  } = {},
): DogfoodNoteDraft {
  const parts = [`#${DOGFOOD_TAG}`, reportIdLines(ids).join('\n')];
  const text = details.trim();
  if (text) parts.push(text);
  const said = transcript?.trim();
  if (includeTranscript && said) parts.push(said);
  return { body: parts.join('\n\n'), tags: [DOGFOOD_TAG] };
}
