// SPDX-License-Identifier: AGPL-3.0-only
// The routing scorer of E2 F2.6 Behavior 2 (T2.6-03): which workspace an item belongs to, from cheap deterministic
// signals. The route stage (T2.6-04) finds the evidence (exact and trigram `entity_aliases` matches, vocabulary hits,
// the people of the capture, the hint, the model's proposal) and this function weighs it. It reads no clock, database
// or model, so the same evidence ranks the same way on the server, in the eval and in a test.
//
// Scoring. Each signal gives a strength in [0, 1] for a workspace. Hits of one kind combine by noisy-OR
// (1 − Π(1 − s)), so a fifth vocabulary word adds less than the first and no kind passes its own weight's ceiling;
// the kinds then add up, and the sum is clamped to [0, 1]. The capture hint adds exactly `hint` (+0.2, F2.6 Behavior 2).
// The result is the normalized score that F2.9 reads as the field's deterministic confidence.
//
// Ambiguity (F2.6 Behavior 1 (d)): the `route.workspace` tie-break runs only when no candidate reaches `minScore`
// (0.5) or the top two are closer than `margin` (0.15). F2.9's conservative combiner reads the same decision.
import type { z } from 'zod';
import type { aliasEntityTypeSchema, aliasProvenanceSchema } from '../enums.js';
import type { VocabularyHit } from './vocabulary.js';

type AliasEntityType = z.infer<typeof aliasEntityTypeSchema>;
type AliasProvenance = z.infer<typeof aliasProvenanceSchema>;

/** The weights and rules of the scorer. Every field has a default in `ROUTING_DEFAULTS`. */
export interface RoutingWeights {
  /** Strength of an exact, fresh, weight-1 alias of the workspace itself ("المطعم" → W2). */
  readonly alias: number;
  /** Strength of one vocabulary term of the workspace. */
  readonly vocabulary: number;
  /** Strength of a person who belongs to exactly one workspace; a person in n workspaces gives each 1/n of it. */
  readonly person: number;
  /** Strength of an exact, fresh, weight-1 alias of a project of the workspace. */
  readonly project: number;
  /** Added to the hinted workspace (`captures.workspace_hint_id`): +0.2 (F2.6 Behavior 2). */
  readonly hint: number;
  /** Multiplied by the model's own confidence in its `workspace_id` proposal. */
  readonly model: number;
  /**
   * The theme day of the capture's time (F6.3), a weak prior. 0 by default: F6.3 Behavior 3 says theme days are not a
   * routing prior so that filing stays content-based, while F2.6 Behavior 2 lists one; the owner decides (see the PR).
   */
  readonly themeDay: number;
  /** A trigram match counts its similarity times this, never more than an exact match. */
  readonly trigram: number;
  /** Half-life of an alias's recency, in days since its `last_hit_at` (F2.8 Behavior 2 decays weights over 60 days). */
  readonly recencyHalfLifeDays: number;
  /** What recency keeps of an alias that was never hit or not for a long time. */
  readonly recencyFloor: number;
  /** Below this top score the tie-break runs (F2.6 Behavior 1 (d)). */
  readonly minScore: number;
  /** When the top two are closer than this the tie-break runs (F2.6 Behavior 1 (d), default 0.15). */
  readonly margin: number;
}

export const ROUTING_DEFAULTS: RoutingWeights = {
  alias: 0.6,
  vocabulary: 0.3,
  person: 0.45,
  project: 0.5,
  hint: 0.2,
  model: 0.35,
  themeDay: 0,
  trigram: 0.9,
  recencyHalfLifeDays: 60,
  recencyFloor: 0.85,
  minScore: 0.5,
  margin: 0.15,
};

/** A workspace that can receive the item. An archived one is never a candidate, nor a hint (F2.6 "Edge cases"). */
export interface RoutingWorkspace {
  readonly id: string;
  readonly archived: boolean;
}

/** The columns of an `entity_aliases` row that scoring reads (02-architecture §2.6). */
export interface RoutingAlias {
  readonly entity_type: AliasEntityType;
  readonly entity_id: string;
  readonly workspace_id: string | null;
  readonly alias: string;
  /** 0–1; corrections move it (F2.8). */
  readonly weight: number;
  readonly provenance: AliasProvenance;
  readonly confirmed_at: string | null;
  readonly last_hit_at: string | null;
  readonly expires_at: string | null;
}

/** An alias that the route stage matched in the text: exactly on `alias_norm`, or by `pg_trgm` similarity (≥ 0.45). */
export type AliasHit =
  | { readonly alias: RoutingAlias; readonly match: 'exact' }
  | { readonly alias: RoutingAlias; readonly match: 'trigram'; readonly similarity: number };

/** A person linked to the capture without an alias hit: a WhatsApp sender, or a mention people resolution chose. */
export interface LinkedPerson {
  readonly personId: string;
}

export interface RoutingInput {
  /** The moment of scoring, for alias recency and expiry. Passed in: the scorer reads no clock. */
  readonly now: Date;
  readonly workspaces: readonly RoutingWorkspace[];
  readonly aliasHits?: readonly AliasHit[];
  readonly vocabularyHits?: readonly VocabularyHit[];
  readonly people?: readonly LinkedPerson[];
  /** `person_workspaces` of the people involved: person id → the ids of the workspaces they belong to. */
  readonly personWorkspaces?: ReadonlyMap<string, readonly string[]>;
  /** Project id → its workspace, for project aliases. */
  readonly projectWorkspaces?: ReadonlyMap<string, string>;
  /** `captures.workspace_hint_id`. */
  readonly hintWorkspaceId?: string | null;
  /** The extractor's or `route.workspace`'s proposal. An unknown or archived workspace is dropped, never trusted. */
  readonly modelProposal?: { readonly workspaceId: string; readonly confidence: number } | null;
  /** The workspace of the theme day at the capture's time (F6.3), if one is configured. */
  readonly themeDayWorkspaceId?: string | null;
  readonly weights?: Partial<RoutingWeights>;
}

/**
 * One piece of evidence for a workspace, in the structured explanation of F2.6 Behavior 8 (F2.7 renders it).
 * `strength` is what the piece gave before its kind was combined; `term` is the text that matched.
 */
export type RoutingSignal =
  | {
      readonly signal: 'alias';
      readonly term: string;
      readonly entity: `${AliasEntityType}:${string}`;
      readonly match: 'exact' | 'trigram';
      readonly strength: number;
    }
  | { readonly signal: 'vocabulary'; readonly term: string; readonly strength: number }
  | {
      readonly signal: 'person';
      readonly person: string;
      readonly term: string | null;
      readonly match: 'exact' | 'trigram' | null;
      readonly strength: number;
    }
  | {
      readonly signal: 'project';
      readonly project: string;
      readonly term: string;
      readonly match: 'exact' | 'trigram';
      readonly strength: number;
    }
  | { readonly signal: 'hint'; readonly strength: number }
  | { readonly signal: 'model'; readonly confidence: number; readonly strength: number }
  | { readonly signal: 'theme_day'; readonly strength: number };

export type RoutingSignalKind = RoutingSignal['signal'];

export interface RoutingCandidate {
  readonly workspaceId: string;
  /** 0–1, rounded to 4 decimals. */
  readonly score: number;
  /** The candidate's evidence, strongest first. */
  readonly signals: readonly RoutingSignal[];
}

/** Why the tie-break runs: no evidence at all, no candidate ≥ `minScore`, or the top two within `margin`. */
export type RoutingAmbiguity = 'no_candidate' | 'low_score' | 'within_margin';

export interface RoutingResult {
  /** Workspaces with any evidence, best first; ties by workspace id, so the order never depends on input order. */
  readonly candidates: readonly RoutingCandidate[];
  /** The best candidate, or null when nothing points anywhere. */
  readonly top: RoutingCandidate | null;
  /** Null when the top candidate wins on its own; else why `route.workspace` (or F2.9's question) is needed. */
  readonly ambiguity: RoutingAmbiguity | null;
}

const DAY_MS = 86_400_000;

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

/** 1 for an alias hit just now, falling towards `floor` with the half-life; `floor` for one never hit. */
function recencyOf(lastHitAt: string | null, now: Date, weights: RoutingWeights): number {
  if (lastHitAt === null) return weights.recencyFloor;
  const hit = Date.parse(lastHitAt);
  if (Number.isNaN(hit)) return weights.recencyFloor;
  const ageDays = Math.max(0, now.getTime() - hit) / DAY_MS;
  const fresh = 2 ** (-ageDays / weights.recencyHalfLifeDays);
  return weights.recencyFloor + (1 - weights.recencyFloor) * fresh;
}

/**
 * Whether an alias may be a routing signal: not expired (an old name after a rename, F4.1), and not an external alias
 * the owner has not confirmed (F2.6 Behavior 5, AC7; 03-ai §3.4).
 */
export function isRoutableAlias(alias: RoutingAlias, now: Date): boolean {
  if (alias.provenance === 'external' && alias.confirmed_at === null) return false;
  if (alias.expires_at !== null && Date.parse(alias.expires_at) <= now.getTime()) return false;
  return true;
}

/** How much a hit is worth before its kind's weight: alias weight × recency × match quality. */
function hitFactor(hit: AliasHit, now: Date, weights: RoutingWeights): number {
  const match = hit.match === 'exact' ? 1 : clamp01(hit.similarity) * weights.trigram;
  return clamp01(hit.alias.weight) * recencyOf(hit.alias.last_hit_at, now, weights) * match;
}

/** Evidence collected per workspace and kind, before combining. */
type Evidence = Map<string, Map<RoutingSignalKind, RoutingSignal[]>>;

/**
 * Ranks the workspaces for one item (E2 F2.6 Behavior 2). Signals that point to a workspace that is not an active
 * candidate (archived, unknown, another tenant's) are dropped.
 */
export function scoreRouting(input: RoutingInput): RoutingResult {
  const weights: RoutingWeights = { ...ROUTING_DEFAULTS, ...input.weights };
  const active = new Set(input.workspaces.filter((w) => !w.archived).map((w) => w.id));
  const evidence: Evidence = new Map();
  const add = (workspaceId: string | null | undefined, signal: RoutingSignal): void => {
    if (!workspaceId || !active.has(workspaceId) || signal.strength <= 0) return;
    const kinds = evidence.get(workspaceId) ?? new Map<RoutingSignalKind, RoutingSignal[]>();
    evidence.set(workspaceId, kinds);
    const list = kinds.get(signal.signal) ?? [];
    kinds.set(signal.signal, list);
    list.push(signal);
  };
  const workspacesOf = (personId: string): readonly string[] =>
    [...new Set(input.personWorkspaces?.get(personId) ?? [])].filter((id) => active.has(id));

  // People: the strongest reason per person, then split over the workspaces they belong to.
  const people = new Map<
    string,
    { factor: number; term: string | null; match: 'exact' | 'trigram' | null }
  >();
  const notePerson = (
    personId: string,
    factor: number,
    term: string | null,
    match: 'exact' | 'trigram' | null,
  ): void => {
    const known = people.get(personId);
    if (!known || factor > known.factor) people.set(personId, { factor, term, match });
  };
  for (const person of input.people ?? []) notePerson(person.personId, 1, null, null);

  for (const hit of input.aliasHits ?? []) {
    const { alias } = hit;
    if (!isRoutableAlias(alias, input.now)) continue;
    const factor = hitFactor(hit, input.now, weights);
    switch (alias.entity_type) {
      case 'person':
        notePerson(alias.entity_id, factor, alias.alias, hit.match);
        break;
      case 'project':
        add(input.projectWorkspaces?.get(alias.entity_id) ?? alias.workspace_id, {
          signal: 'project',
          project: alias.entity_id,
          term: alias.alias,
          match: hit.match,
          strength: weights.project * factor,
        });
        break;
      case 'workspace':
        add(alias.entity_id, {
          signal: 'alias',
          term: alias.alias,
          entity: `workspace:${alias.entity_id}`,
          match: hit.match,
          strength: weights.alias * factor,
        });
        break;
      case 'tag':
      case 'place':
      case 'goal':
        // A tag, place or goal alias points to a workspace only when its row belongs to one.
        add(alias.workspace_id, {
          signal: 'alias',
          term: alias.alias,
          entity: `${alias.entity_type}:${alias.entity_id}`,
          match: hit.match,
          strength: weights.alias * factor,
        });
    }
  }

  for (const [personId, { factor, term, match }] of people) {
    const homes = workspacesOf(personId);
    for (const workspaceId of homes) {
      add(workspaceId, {
        signal: 'person',
        person: personId,
        term,
        match,
        strength: (weights.person * factor) / homes.length,
      });
    }
  }

  for (const hit of input.vocabularyHits ?? []) {
    add(hit.workspaceId, { signal: 'vocabulary', term: hit.term, strength: weights.vocabulary });
  }

  add(input.hintWorkspaceId, { signal: 'hint', strength: weights.hint });

  if (input.modelProposal) {
    const confidence = clamp01(input.modelProposal.confidence);
    add(input.modelProposal.workspaceId, {
      signal: 'model',
      confidence,
      strength: weights.model * confidence,
    });
  }

  add(input.themeDayWorkspaceId, { signal: 'theme_day', strength: weights.themeDay });

  const candidates = [...evidence].map(([workspaceId, kinds]): RoutingCandidate => {
    let total = 0;
    for (const [kind, list] of kinds) {
      // The hint is a plain +0.2 (F2.6 Behavior 2); one per item, so combining changes nothing for it.
      total +=
        kind === 'hint'
          ? list.reduce((sum, s) => sum + s.strength, 0)
          : 1 - list.reduce((rest, s) => rest * (1 - clamp01(s.strength)), 1);
    }
    const signals = [...kinds.values()]
      .flat()
      .map((s) => ({ ...s, strength: round4(s.strength) }))
      .sort((a, b) => b.strength - a.strength);
    return { workspaceId, score: round4(clamp01(total)), signals };
  });
  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      (a.workspaceId < b.workspaceId ? -1 : a.workspaceId > b.workspaceId ? 1 : 0),
  );

  const [top, second] = candidates;
  let ambiguity: RoutingAmbiguity | null = null;
  if (!top) ambiguity = 'no_candidate';
  else if (top.score < weights.minScore) ambiguity = 'low_score';
  // Compared in rounded units, so 0.65 vs 0.5 is exactly the margin and not a float hair under it.
  else if (second && round4(top.score - second.score) < weights.margin) ambiguity = 'within_margin';
  return { candidates, top: top ?? null, ambiguity };
}

/**
 * Whether a candidate has the deterministic support that F2.9's conservative combiner asks of the workspace field:
 * an exact alias hit (of the workspace, a project of it or one of its people), a vocabulary hit, a person → workspace
 * link or the hint (E2 F2.9 Behavior 1). The model and the theme day alone are not support.
 */
export function hasDeterministicSupport(candidate: RoutingCandidate): boolean {
  return candidate.signals.some((s) => {
    switch (s.signal) {
      case 'alias':
      case 'project':
        return s.match === 'exact';
      case 'vocabulary':
      case 'person':
      case 'hint':
        return true;
      case 'model':
      case 'theme_day':
        return false;
    }
  });
}
