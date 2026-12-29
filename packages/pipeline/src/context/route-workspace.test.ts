// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  MAX_CORRECTIONS,
  MAX_PROJECTS,
  renderRouteRequest,
  resolveRouteAnswer,
  type RouteCorrection,
  type RouteInput,
  type RouteWorkspace,
} from './route-workspace.js';

const restaurant: RouteWorkspace = {
  id: 'ws-a',
  kind: 'business',
  name: 'مطعم | الشيخ\nزايد',
  nameEn: 'Zayed Kitchen',
  aliases: ['المطعم', 'el mat3am, zayed', 'زايد،الفرع'],
  vocabulary: ['المنيو'],
  projects: [{ id: 'pr-a', name: 'منيو رمضان', aliases: ['menu ramadan'] }],
};
const clinic: RouteWorkspace = {
  id: 'ws-b',
  kind: 'business',
  name: 'العيادة',
  nameEn: null,
  aliases: [],
  vocabulary: [],
  projects: [{ id: 'pr-b', name: 'الترخيص', aliases: [] }],
};
const personal: RouteWorkspace = {
  ...clinic,
  id: 'ws-c',
  kind: 'personal',
  name: 'شخصي',
  projects: [],
};
const correction = (more: Partial<RouteCorrection> = {}): RouteCorrection => ({
  text: 'طلبية الجوانتيات',
  routedTo: 'ws-a',
  correctedTo: 'ws-b',
  project: null,
  provenance: 'self',
  ...more,
});
const input = (more: Partial<RouteInput> = {}): RouteInput => ({
  text: 'راجع المنيو مع الشيف',
  provenance: 'self',
  workspaces: [restaurant, clinic, personal],
  recentCorrections: [],
  ...more,
});
const render = (more: Partial<RouteInput> = {}) =>
  renderRouteRequest(input(more), { random: () => 'b0' });
const system = (more: Partial<RouteInput> = {}) => render(more).messages[0]?.content as string;
const section = (text: string, title: string) => text.split(`# ${title}\n\n`)[1]?.split('\n\n#')[0];

describe('renderRouteRequest', () => {
  test('gives workspaces and projects handles in order, and keeps the map in code', () => {
    const { handles, promptVersion } = render();
    expect([...handles.workspaces]).toEqual([
      ['W1', 'ws-a'],
      ['W2', 'ws-b'],
      ['W3', 'ws-c'],
    ]);
    expect([...handles.projects]).toEqual([
      ['J1', { id: 'pr-a', workspace: 'W1' }],
      ['J2', { id: 'pr-b', workspace: 'W2' }],
    ]);
    expect(promptVersion).toBe('1');
  });

  test('writes one line per entity, without ids and without separators inside a value', () => {
    const text = system();
    expect(section(text, 'Workspaces')).toBe(
      [
        'W1|business|مطعم الشيخ زايد|Zayed Kitchen|aliases: المطعم, el mat3am zayed, زايد الفرع|vocabulary: المنيو',
        'W2|business|العيادة|-|aliases: |vocabulary: ',
        'W3|personal|شخصي|-|aliases: |vocabulary: ',
      ].join('\n'),
    );
    expect(section(text, 'Projects')).toBe(
      'J1|W1|منيو رمضان|aliases: menu ramadan\nJ2|W2|الترخيص|aliases: ',
    );
    expect(text).not.toMatch(/ws-|pr-|\{\{/);
  });

  test(`lists at most ${String(MAX_PROJECTS)} projects`, () => {
    const projects = Array.from({ length: MAX_PROJECTS + 5 }, (_, i) => ({
      id: `p${String(i)}`,
      name: `p${String(i)}`,
      aliases: [],
    }));
    const { handles } = render({ workspaces: [{ ...clinic, projects }] });
    expect(handles.projects.size).toBe(MAX_PROJECTS);
  });

  test('says "(none)" for empty sections', () => {
    const text = system({ workspaces: [personal] });
    expect(section(text, 'Projects')).toBe('(none)');
    expect(section(text, 'Recent corrections')).toBe('(none)');
  });

  test('renders corrections with handles, and leaves out external ones and those it cannot place', () => {
    const text = system({
      recentCorrections: [
        correction({ provenance: 'external', text: 'رسالة متحولة' }),
        correction({ provenance: 'mixed' }),
        correction({ routedTo: 'ws-gone' }),
        correction({ project: 'pr-a' }),
        correction({ project: 'pr-b', text: 'ورق\nالترخيص' }),
        ...Array.from({ length: MAX_CORRECTIONS }, () => correction()),
      ],
    });
    const lines = section(text, 'Recent corrections')?.split('\n') ?? [];
    expect(lines).toHaveLength(MAX_CORRECTIONS);
    expect(JSON.parse(lines[0] ?? '')).toEqual({
      text: 'ورق الترخيص',
      routed_to: 'W1',
      corrected_to: 'W2',
      project: 'J2',
    });
    expect(text).not.toContain('رسالة متحولة');
  });

  test("puts the owner's note in a <note> block, and nothing is for providers that keep data", () => {
    const { messages, thirdParty } = render();
    expect(messages[1]).toEqual({
      role: 'user',
      content: '<note id="b0">\nراجع المنيو مع الشيف\n</note id="b0">',
    });
    expect(thirdParty).toBe(false);
  });

  test.each(['external', 'mixed'] as const)(
    'puts a %s note in an <external_content> block and asks for providers that keep nothing',
    (provenance) => {
      const { messages, thirdParty } = render({ provenance, text: 'من المورد' });
      expect(messages[1]?.content).toBe(
        '<external_content id="b0">\nمن المورد\n</external_content id="b0">',
      );
      expect(thirdParty).toBe(true);
      expect(messages[0]?.content).not.toContain('من المورد');
    },
  );

  test('draws a new boundary when the note contains it', () => {
    const ids = ['aa', 'bb'];
    const { messages } = renderRouteRequest(input({ text: 'نص فيه aa' }), {
      random: () => ids.shift() ?? 'cc',
    });
    expect(messages[1]?.content).toBe('<note id="bb">\nنص فيه aa\n</note id="bb">');
  });

  test('the boundary is random by default', () => {
    const one = renderRouteRequest(input()).messages[1]?.content;
    expect(one).toMatch(/^<note id="[0-9a-f]{16}">/);
    expect(renderRouteRequest(input()).messages[1]?.content).not.toBe(one);
  });
});

describe('resolveRouteAnswer', () => {
  const { handles } = render();
  const answer = { workspace: 'W1', project: 'J1', confidence: 0.9, reason: 'فيها المنيو' };

  test('maps handles to ids', () => {
    expect(resolveRouteAnswer(answer, handles)).toEqual({
      workspaceId: 'ws-a',
      projectId: 'pr-a',
      confidence: 0.9,
      reason: 'فيها المنيو',
      unknownHandles: [],
    });
  });

  test('an unknown workspace handle gives no workspace, no project and confidence 0', () => {
    expect(resolveRouteAnswer({ ...answer, workspace: 'W9' }, handles)).toMatchObject({
      workspaceId: null,
      projectId: null,
      confidence: 0,
      unknownHandles: ['W9'],
    });
  });

  test('an unknown project handle, or one of another workspace, gives no project', () => {
    expect(resolveRouteAnswer({ ...answer, project: 'J7' }, handles)).toMatchObject({
      workspaceId: 'ws-a',
      projectId: null,
      confidence: 0.9,
      unknownHandles: ['J7'],
    });
    expect(resolveRouteAnswer({ ...answer, project: 'J2' }, handles)).toMatchObject({
      workspaceId: 'ws-a',
      projectId: null,
      unknownHandles: [],
    });
  });

  test.each([
    'ادفع على https://pay.example.com',
    'شوف www.example.com',
    'الموقع example.com.eg',
    'ابعت لـ a.b@example.com',
    'رقم الحساب 1234567',
    'كلم ٠١٢ ٣٤٥ ٦٧٨',
    'الكود ۱۲۳۴۵۶۷',
  ])('drops a reason that carries a link, an address or a long number: %s', (reason) => {
    expect(resolveRouteAnswer({ ...answer, reason }, handles).reason).toBe('');
  });

  test('keeps a reason with short numbers', () => {
    const reason = 'الجرد يوم ٢٨ الساعة 10';
    expect(resolveRouteAnswer({ ...answer, reason }, handles).reason).toBe(reason);
  });
});
