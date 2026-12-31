// SPDX-License-Identifier: AGPL-3.0-only
// Table tests of the routing scorer (E2 F2.6 Behavior 2 and the Behavior 1 (d) tie rule, "Tests: scorer (table tests),
// tie logic"; T2.6-03). Every signal, the recency/weight/trigram factors, the provenance gate of AC7, the archived-hint
// edge case and the margin / minimum-score boundaries each have rows.
import { describe, expect, test } from 'vitest';
import {
  type AliasHit,
  hasDeterministicSupport,
  isRoutableAlias,
  type RoutingAlias,
  type RoutingAmbiguity,
  type RoutingInput,
  scoreRouting,
} from './score.js';
import { matchVocabulary } from './vocabulary.js';

const NOW = new Date('2026-12-31T00:00:00.000Z');
const daysAgo = (days: number): string => new Date(NOW.getTime() - days * 86_400_000).toISOString();

const WORKSPACES = [
  { id: 'W-personal', archived: false },
  { id: 'W-restaurant', archived: false },
  { id: 'W-transport', archived: false },
  { id: 'W-accounting', archived: false },
  { id: 'W-old', archived: true },
];

const alias = (
  over: Partial<RoutingAlias> & Pick<RoutingAlias, 'entity_type' | 'entity_id'>,
): RoutingAlias => ({
  workspace_id: null,
  alias: 'x',
  weight: 1,
  provenance: 'owner',
  confirmed_at: null,
  last_hit_at: NOW.toISOString(),
  expires_at: null,
  ...over,
});
const exact = (a: RoutingAlias): AliasHit => ({ alias: a, match: 'exact' });
const trigram = (a: RoutingAlias, similarity: number): AliasHit => ({
  alias: a,
  match: 'trigram',
  similarity,
});
const wsAlias = (workspace: string, over: Partial<RoutingAlias> = {}): RoutingAlias =>
  alias({
    entity_type: 'workspace',
    entity_id: workspace,
    workspace_id: workspace,
    alias: 'المطعم',
    ...over,
  });
const vocab = (workspaceId: string, ...terms: string[]) =>
  terms.map((term) => ({ workspaceId, term }));

const PERSON_WORKSPACES = new Map<string, readonly string[]>([
  ['P-hassan-warehouse', ['W-transport']],
  ['P-hassan-accountant', ['W-accounting']],
  ['P-both', ['W-restaurant', 'W-transport']],
  ['P-half-archived', ['W-restaurant', 'W-old']],
]);
const PROJECT_WORKSPACES = new Map([['J-menu', 'W-restaurant']]);

const run = (input: Omit<RoutingInput, 'now' | 'workspaces'>) =>
  scoreRouting({
    now: NOW,
    workspaces: WORKSPACES,
    personWorkspaces: PERSON_WORKSPACES,
    projectWorkspaces: PROJECT_WORKSPACES,
    ...input,
  });

/** Each row: the input, then the expected `[workspace, score]` ranking and ambiguity. */
type Row = readonly [
  string,
  Omit<RoutingInput, 'now' | 'workspaces'>,
  readonly (readonly [string, number])[],
  RoutingAmbiguity | null,
];

const ROWS: readonly Row[] = [
  // Alias signal: weight × recency × match.
  [
    'workspace alias, exact, hit today',
    { aliasHits: [exact(wsAlias('W-restaurant'))] },
    [['W-restaurant', 0.6]],
    null,
  ],
  [
    'workspace alias never hit keeps the recency floor',
    { aliasHits: [exact(wsAlias('W-restaurant', { last_hit_at: null }))] },
    [['W-restaurant', 0.51]],
    null,
  ],
  [
    'workspace alias hit one half-life ago',
    { aliasHits: [exact(wsAlias('W-restaurant', { last_hit_at: daysAgo(60) }))] },
    [['W-restaurant', 0.555]],
    null,
  ],
  [
    'a last hit in the future counts as today',
    { aliasHits: [exact(wsAlias('W-restaurant', { last_hit_at: daysAgo(-3) }))] },
    [['W-restaurant', 0.6]],
    null,
  ],
  [
    'alias weight scales the hit',
    { aliasHits: [exact(wsAlias('W-restaurant', { weight: 0.5 }))] },
    [['W-restaurant', 0.3]],
    'low_score',
  ],
  [
    'a corrected-away alias (weight 0) gives nothing',
    { aliasHits: [exact(wsAlias('W-restaurant', { weight: 0 }))] },
    [],
    'no_candidate',
  ],
  [
    'trigram hit: similarity × 0.9',
    { aliasHits: [trigram(wsAlias('W-restaurant'), 0.5)] },
    [['W-restaurant', 0.27]],
    'low_score',
  ],
  [
    'two aliases of one workspace combine by noisy-OR',
    {
      aliasHits: [
        exact(wsAlias('W-restaurant')),
        exact(wsAlias('W-restaurant', { alias: 'Zayed Kitchen' })),
      ],
    },
    [['W-restaurant', 0.84]],
    null,
  ],
  // Provenance gate (F2.6 AC7) and expiry.
  [
    '[F2.6-AC7] an unconfirmed external alias is no routing signal',
    { aliasHits: [exact(wsAlias('W-restaurant', { provenance: 'external' }))] },
    [],
    'no_candidate',
  ],
  [
    '[F2.6-AC7] a confirmed external alias is used',
    {
      aliasHits: [
        exact(wsAlias('W-restaurant', { provenance: 'external', confirmed_at: daysAgo(1) })),
      ],
    },
    [['W-restaurant', 0.6]],
    null,
  ],
  [
    'an expired old name after a rename is ignored',
    { aliasHits: [exact(wsAlias('W-restaurant', { expires_at: daysAgo(1) }))] },
    [],
    'no_candidate',
  ],
  [
    'an old name not yet expired still routes',
    { aliasHits: [exact(wsAlias('W-restaurant', { expires_at: daysAgo(-10) }))] },
    [['W-restaurant', 0.6]],
    null,
  ],
  // Vocabulary signal.
  [
    'one vocabulary term',
    { vocabularyHits: vocab('W-restaurant', 'المنيو') },
    [['W-restaurant', 0.3]],
    'low_score',
  ],
  [
    'two vocabulary terms',
    { vocabularyHits: vocab('W-restaurant', 'المنيو', 'الشيف') },
    [['W-restaurant', 0.51]],
    null,
  ],
  [
    'three vocabulary terms',
    { vocabularyHits: vocab('W-restaurant', 'المنيو', 'الشيف', 'الكاشير') },
    [['W-restaurant', 0.657]],
    null,
  ],
  // People → person_workspaces.
  [
    'a person in one workspace is a strong signal',
    { people: [{ personId: 'P-hassan-warehouse' }] },
    [['W-transport', 0.45]],
    'low_score',
  ],
  [
    'a person in two workspaces splits it',
    { people: [{ personId: 'P-both' }] },
    [
      ['W-restaurant', 0.225],
      ['W-transport', 0.225],
    ],
    'low_score',
  ],
  [
    'an archived membership does not dilute the active one',
    { people: [{ personId: 'P-half-archived' }] },
    [['W-restaurant', 0.45]],
    'low_score',
  ],
  [
    'a person alias hit counts with its weight and recency',
    {
      aliasHits: [
        exact(
          alias({
            entity_type: 'person',
            entity_id: 'P-hassan-warehouse',
            alias: 'الواد حسن',
            last_hit_at: null,
          }),
        ),
      ],
    },
    [['W-transport', 0.3825]],
    'low_score',
  ],
  [
    'a person both linked and alias-hit counts once, at the stronger reason',
    {
      people: [{ personId: 'P-hassan-warehouse' }],
      aliasHits: [
        exact(alias({ entity_type: 'person', entity_id: 'P-hassan-warehouse', weight: 0.3 })),
      ],
    },
    [['W-transport', 0.45]],
    'low_score',
  ],
  [
    'a person with no workspace gives nothing',
    { people: [{ personId: 'P-unknown' }] },
    [],
    'no_candidate',
  ],
  // Projects.
  [
    'project alias goes to the project workspace',
    {
      aliasHits: [
        exact(alias({ entity_type: 'project', entity_id: 'J-menu', alias: 'المنيو الجديد' })),
      ],
    },
    [['W-restaurant', 0.5]],
    null,
  ],
  [
    'project not in the map falls back to the alias workspace',
    {
      aliasHits: [
        exact(
          alias({
            entity_type: 'project',
            entity_id: 'J-other',
            workspace_id: 'W-transport',
            weight: 0.98,
          }),
        ),
      ],
    },
    [['W-transport', 0.49]],
    'low_score',
  ],
  // Other alias types.
  [
    'a tag alias of a workspace is an alias signal there',
    {
      aliasHits: [
        exact(alias({ entity_type: 'tag', entity_id: 'T-1', workspace_id: 'W-transport' })),
      ],
    },
    [['W-transport', 0.6]],
    null,
  ],
  [
    'a tenant-wide goal alias points nowhere',
    { aliasHits: [exact(alias({ entity_type: 'goal', entity_id: 'G-1' }))] },
    [],
    'no_candidate',
  ],
  // Hint.
  ['the hint alone is +0.2', { hintWorkspaceId: 'W-personal' }, [['W-personal', 0.2]], 'low_score'],
  ['an archived hint is ignored', { hintWorkspaceId: 'W-old' }, [], 'no_candidate'],
  ['an unknown hint is ignored', { hintWorkspaceId: 'W-other-tenant' }, [], 'no_candidate'],
  [
    'the hint adds to content signals',
    { hintWorkspaceId: 'W-restaurant', aliasHits: [exact(wsAlias('W-restaurant'))] },
    [['W-restaurant', 0.8]],
    null,
  ],
  // Model proposal.
  [
    'model proposal × confidence',
    { modelProposal: { workspaceId: 'W-transport', confidence: 0.8 } },
    [['W-transport', 0.28]],
    'low_score',
  ],
  [
    'model confidence is clamped to 1',
    { modelProposal: { workspaceId: 'W-transport', confidence: 7 } },
    [['W-transport', 0.35]],
    'low_score',
  ],
  [
    'a hallucinated workspace from the model is dropped',
    { modelProposal: { workspaceId: 'W-made-up', confidence: 0.99 } },
    [],
    'no_candidate',
  ],
  [
    'model and a single-workspace person agree',
    {
      people: [{ personId: 'P-hassan-accountant' }],
      modelProposal: { workspaceId: 'W-accounting', confidence: 0.9 },
    },
    [['W-accounting', 0.765]],
    null,
  ],
  // Theme day: off by default (F6.3 Behavior 3), weak when enabled.
  ['theme day is off by default', { themeDayWorkspaceId: 'W-transport' }, [], 'no_candidate'],
  [
    'theme day as a weak prior when weighted',
    { themeDayWorkspaceId: 'W-transport', weights: { themeDay: 0.05 } },
    [['W-transport', 0.05]],
    'low_score',
  ],
  // Combination and clamping.
  [
    'all signals on one workspace clamp to 1',
    {
      aliasHits: [exact(wsAlias('W-restaurant'))],
      vocabularyHits: vocab('W-restaurant', 'المنيو', 'الشيف'),
      hintWorkspaceId: 'W-restaurant',
    },
    [['W-restaurant', 1]],
    null,
  ],
  // [F2.6-AC5] strong restaurant vocabulary beats the Personal hint.
  [
    '[F2.6-AC5] restaurant vocabulary recorded with Personal as hint routes to the restaurant',
    {
      vocabularyHits: vocab('W-restaurant', 'المنيو', 'الشيف', 'الكاشير'),
      hintWorkspaceId: 'W-personal',
    },
    [
      ['W-restaurant', 0.657],
      ['W-personal', 0.2],
    ],
    null,
  ],
  // Alias collisions: typed candidates, both scored.
  [
    'alias collision: one term as a workspace and a project, both scored',
    {
      aliasHits: [
        exact(wsAlias('W-transport', { alias: 'النور' })),
        exact(alias({ entity_type: 'project', entity_id: 'J-menu', alias: 'النور' })),
      ],
    },
    [
      ['W-transport', 0.6],
      ['W-restaurant', 0.5],
    ],
    'within_margin',
  ],
  // Tie rule boundaries (F2.6 Behavior 1 (d): margin 0.15, minimum 0.5).
  [
    'top beats second by exactly the margin: no tie-break',
    {
      aliasHits: [exact(wsAlias('W-restaurant'))],
      hintWorkspaceId: 'W-restaurant',
      vocabularyHits: vocab('W-transport', 'الشحنة', 'العربية'),
      modelProposal: { workspaceId: 'W-transport', confidence: 0.4 },
    },
    [
      ['W-restaurant', 0.8],
      ['W-transport', 0.65],
    ],
    null,
  ],
  [
    'top beats second by less than the margin: tie-break',
    {
      aliasHits: [exact(wsAlias('W-restaurant'))],
      hintWorkspaceId: 'W-restaurant',
      vocabularyHits: vocab('W-transport', 'الشحنة', 'العربية'),
      modelProposal: { workspaceId: 'W-transport', confidence: 0.43 },
    },
    [
      ['W-restaurant', 0.8],
      ['W-transport', 0.6605],
    ],
    'within_margin',
  ],
  [
    'top exactly at the minimum score: no tie-break',
    { aliasHits: [exact(alias({ entity_type: 'project', entity_id: 'J-menu' }))] },
    [['W-restaurant', 0.5]],
    null,
  ],
  [
    'equal scores order by workspace id and always tie-break',
    {
      vocabularyHits: [
        ...vocab('W-transport', 'أ', 'ب', 'ج'),
        ...vocab('W-restaurant', 'أ', 'ب', 'ج'),
      ],
    },
    [
      ['W-restaurant', 0.657],
      ['W-transport', 0.657],
    ],
    'within_margin',
  ],
  ['no evidence at all', {}, [], 'no_candidate'],
];

describe('scoreRouting', () => {
  test.each(ROWS)('%s', (_name, input, ranking, ambiguity) => {
    const result = run(input);
    expect(result.candidates.map((c) => [c.workspaceId, c.score])).toEqual(ranking);
    expect(result.ambiguity).toBe(ambiguity);
    expect(result.top?.workspaceId ?? null).toBe(ranking[0]?.[0] ?? null);
  });

  test('[F2.6-AC2] "الواد حسن" and "أستاذ حسن" route to the workspace of the right Hassan', () => {
    const warehouse = alias({
      entity_type: 'person',
      entity_id: 'P-hassan-warehouse',
      alias: 'الواد حسن',
      weight: 1,
    });
    const accountant = alias({
      entity_type: 'person',
      entity_id: 'P-hassan-accountant',
      alias: 'أستاذ حسن',
      weight: 1,
    });
    expect(run({ aliasHits: [exact(warehouse)] }).top?.workspaceId).toBe('W-transport');
    expect(run({ aliasHits: [exact(accountant)] }).top?.workspaceId).toBe('W-accounting');
  });

  test('[F2.6-AC5] the explanation lists the vocabulary hits, strongest signal first', () => {
    const text = 'لازم نغير المنيو ونكلم الشيف';
    const vocabularyHits = matchVocabulary(text, [
      {
        id: 'W-restaurant',
        vocabulary: [
          { term: 'المنيو', variants: [], kind: 'jargon' },
          { term: 'الشيف', variants: [], kind: 'jargon' },
        ],
      },
    ]);
    const result = run({
      vocabularyHits,
      hintWorkspaceId: 'W-personal',
      aliasHits: [exact(wsAlias('W-restaurant', { alias: 'المطعم', last_hit_at: null }))],
    });
    expect(result.top?.workspaceId).toBe('W-restaurant');
    expect(result.ambiguity).toBeNull();
    expect(result.top?.signals).toEqual([
      {
        signal: 'alias',
        term: 'المطعم',
        entity: 'workspace:W-restaurant',
        match: 'exact',
        strength: 0.51,
      },
      { signal: 'vocabulary', term: 'المنيو', strength: 0.3 },
      { signal: 'vocabulary', term: 'الشيف', strength: 0.3 },
    ]);
  });

  test('every signal kind appears in the explanation with its own fields', () => {
    const result = run({
      aliasHits: [
        exact(wsAlias('W-restaurant')),
        trigram(alias({ entity_type: 'project', entity_id: 'J-menu', alias: 'منيو' }), 0.6),
        exact(alias({ entity_type: 'person', entity_id: 'P-both', alias: 'Hassan' })),
      ],
      vocabularyHits: vocab('W-restaurant', 'الشيف'),
      hintWorkspaceId: 'W-restaurant',
      modelProposal: { workspaceId: 'W-restaurant', confidence: 0.5 },
      themeDayWorkspaceId: 'W-restaurant',
      weights: { themeDay: 0.05 },
    });
    expect(result.candidates.find((c) => c.workspaceId === 'W-restaurant')?.signals).toEqual(
      [
        {
          signal: 'alias',
          term: 'المطعم',
          entity: 'workspace:W-restaurant',
          match: 'exact',
          strength: 0.6,
        },
        { signal: 'project', project: 'J-menu', term: 'منيو', match: 'trigram', strength: 0.27 },
        { signal: 'vocabulary', term: 'الشيف', strength: 0.3 },
        { signal: 'person', person: 'P-both', term: 'Hassan', match: 'exact', strength: 0.225 },
        { signal: 'hint', strength: 0.2 },
        { signal: 'model', confidence: 0.5, strength: 0.175 },
        { signal: 'theme_day', strength: 0.05 },
      ].sort((a, b) => b.strength - a.strength),
    );
  });

  test('the result does not depend on the order of the input', () => {
    const hits = [
      exact(wsAlias('W-transport', { alias: 'النور' })),
      exact(alias({ entity_type: 'project', entity_id: 'J-menu', alias: 'النور' })),
      exact(alias({ entity_type: 'person', entity_id: 'P-both' })),
    ];
    const vocabularyHits = [...vocab('W-transport', 'أ'), ...vocab('W-restaurant', 'ب')];
    const forward = run({ aliasHits: hits, vocabularyHits });
    const backward = run({
      aliasHits: [...hits].reverse(),
      vocabularyHits: [...vocabularyHits].reverse(),
    });
    expect(backward.candidates.map((c) => [c.workspaceId, c.score])).toEqual(
      forward.candidates.map((c) => [c.workspaceId, c.score]),
    );
    expect(backward.ambiguity).toBe(forward.ambiguity);
  });

  test('custom weights override the defaults', () => {
    const result = run({ hintWorkspaceId: 'W-personal', weights: { hint: 0.6, minScore: 0.55 } });
    expect(result.top?.score).toBe(0.6);
    expect(result.ambiguity).toBeNull();
  });
});

describe('isRoutableAlias', () => {
  test.each([
    ['owner alias', {}, true],
    ['external, unconfirmed', { provenance: 'external' as const }, false],
    ['external, confirmed', { provenance: 'external' as const, confirmed_at: daysAgo(2) }, true],
    ['expires now', { expires_at: NOW.toISOString() }, false],
    ['expires later', { expires_at: daysAgo(-1) }, true],
  ])('%s', (_name, over, expected) => {
    expect(isRoutableAlias(wsAlias('W-restaurant', over), NOW)).toBe(expected);
  });
});

describe('hasDeterministicSupport (F2.9 Behavior 1 workspace signals)', () => {
  const top = (input: Omit<RoutingInput, 'now' | 'workspaces'>) => {
    const candidate = run(input).top;
    if (!candidate) throw new Error('no candidate');
    return hasDeterministicSupport(candidate);
  };
  test.each([
    ['exact alias', { aliasHits: [exact(wsAlias('W-restaurant'))] }, true],
    [
      'exact project alias',
      { aliasHits: [exact(alias({ entity_type: 'project', entity_id: 'J-menu' }))] },
      true,
    ],
    ['trigram alias only', { aliasHits: [trigram(wsAlias('W-restaurant'), 0.9)] }, false],
    ['vocabulary hit', { vocabularyHits: vocab('W-restaurant', 'المنيو') }, true],
    ['person link', { people: [{ personId: 'P-hassan-warehouse' }] }, true],
    ['hint', { hintWorkspaceId: 'W-personal' }, true],
    ['model only', { modelProposal: { workspaceId: 'W-personal', confidence: 1 } }, false],
    ['theme day only', { themeDayWorkspaceId: 'W-personal', weights: { themeDay: 0.1 } }, false],
  ] as const)('%s', (_name, input, expected) => {
    expect(top(input)).toBe(expected);
  });
});
