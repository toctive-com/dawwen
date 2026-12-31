// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import {
  DOGFOOD_TAG,
  dogfoodNoteDraft,
  githubIssueDraftUrl,
  REPORT_ID_KEYS,
  REPORT_REPOSITORY_URL,
  reportIdLines,
  reportIdsOf,
} from '../index.js';

const CAPTURE = '0193A5B2-7C4D-7E8F-9A0B-1C2D3E4F5A6B';
const TRANSCRIPT = 'كلّم أحمد بكرة الساعة ٣ عن فلوس الإيجار 01001234567';

const IDS = {
  capture_id: CAPTURE,
  app_version: '0.4.2',
  platform: 'android',
  os_version: '15',
  form_factor: 'phone',
  locale: 'ar',
  sync_state: 'synced',
  sync_pending: 0,
  pipeline_state: 'needs_review',
} as const;

/** The query of a draft address, decoded. Core has no DOM types, so no `URL` here. */
function paramsOf(url: string): Map<string, string> {
  const query = url.slice(url.indexOf('?') + 1);
  return new Map(
    query.split('&').map((pair) => {
      const [key = '', value = ''] = pair.split('=');
      return [key, decodeURIComponent(value)];
    }),
  );
}

test('[T0.9-16] the GitHub draft opens the dogfood-capture form of the public repository with the ids', () => {
  const url = githubIssueDraftUrl(IDS, 'wrong transcript');
  expect(url.startsWith(`${REPORT_REPOSITORY_URL}/issues/new?`)).toBe(true);
  const params = paramsOf(url);
  expect(params.get('template')).toBe('dogfood-capture.yml');
  expect(params.get('title')).toBe(`dogfood: capture ${CAPTURE.toLowerCase()}`);
  expect(params.get('ids')?.split('\n')).toEqual([
    `capture_id: ${CAPTURE.toLowerCase()}`,
    'app_version: 0.4.2',
    'platform: android',
    'os_version: 15',
    'form_factor: phone',
    'locale: ar',
    'sync_state: synced',
    'sync_pending: 0',
    'pipeline_state: needs_review',
  ]);
  expect(params.get('what')).toBe('wrong transcript');
});

test('[T0.9-16] AC 10: no transcript reaches the GitHub draft, whatever is passed in', () => {
  // A caller that hands over the whole capture row, transcript and all.
  const row = { ...IDS, transcript: TRANSCRIPT, text: TRANSCRIPT, title: 'إيجار', person: 'أحمد' };
  const url = githubIssueDraftUrl(reportIdsOf(row));
  expect(decodeURIComponent(url)).not.toContain('أحمد');
  expect(decodeURIComponent(url)).not.toContain('إيجار');
  expect([...paramsOf(url).keys()].toSorted()).toEqual(['ids', 'template', 'title']);
  // Even with the tick of the private note on, the draft is the same.
  const note = dogfoodNoteDraft(IDS, { transcript: TRANSCRIPT, includeTranscript: true });
  expect(note.body).toContain(TRANSCRIPT);
  expect(githubIssueDraftUrl(IDS)).toBe(githubIssueDraftUrl(reportIdsOf(row)));
});

test('[T0.9-16] content smuggled into an id field is dropped: each id has a closed format', () => {
  const smuggled = {
    capture_id: TRANSCRIPT,
    app_version: '1.0 كلّم أحمد',
    platform: 'android phone of Ahmed',
    os_version: "Ahmed's phone",
    form_factor: 'phone',
    locale: 'ar',
    sync_state: TRANSCRIPT,
    sync_pending: -1,
    pipeline_state: 'filed',
    failure_code: TRANSCRIPT,
  };
  expect(reportIdsOf(smuggled)).toEqual({
    form_factor: 'phone',
    locale: 'ar',
    pipeline_state: 'filed',
  });
  const ids = paramsOf(githubIssueDraftUrl(smuggled as never)).get('ids') ?? '';
  expect(ids).not.toMatch(/أحمد|Ahmed|كلّم/);
  expect(paramsOf(githubIssueDraftUrl(smuggled as never)).get('title')).toBe('dogfood: ');
});

test('[T0.9-16] every value in the draft is one of the known ids, never free form', () => {
  for (const line of reportIdLines(reportIdsOf({ ...IDS, failure_code: 'E_MEDIA_REJECTED' }))) {
    const [key, value] = line.split(': ');
    expect(REPORT_ID_KEYS).toContain(key);
    expect(value).toMatch(/^[0-9A-Za-z._+-]+$/);
  }
});

test('the free text is trimmed and kept short; an empty one adds no field', () => {
  expect(paramsOf(githubIssueDraftUrl(IDS, '   ')).has('what')).toBe(false);
  expect(paramsOf(githubIssueDraftUrl(IDS, `  ${'x'.repeat(5000)}`)).get('what')).toHaveLength(
    1500,
  );
  // From Settings → About there is no capture.
  expect(paramsOf(githubIssueDraftUrl({ app_version: '0.4.2' })).get('title')).toBe('dogfood: ');
});

test('[T0.9-16] AC 10: the private note has the ids and the transcript only when ticked', () => {
  const off = dogfoodNoteDraft(IDS, { details: 'اتحط في المطعم غلط', transcript: TRANSCRIPT });
  expect(off.tags).toEqual([DOGFOOD_TAG]);
  expect(off.body).toContain(`capture_id: ${CAPTURE.toLowerCase()}`);
  expect(off.body).toContain('اتحط في المطعم غلط');
  expect(off.body).not.toContain(TRANSCRIPT);
  const on = dogfoodNoteDraft(IDS, { transcript: TRANSCRIPT, includeTranscript: true });
  expect(on.body).toContain(TRANSCRIPT);
  expect(dogfoodNoteDraft(IDS, { transcript: null, includeTranscript: true }).body).toBe(
    `#${DOGFOOD_TAG}\n\n${reportIdLines(IDS).join('\n')}`,
  );
});
