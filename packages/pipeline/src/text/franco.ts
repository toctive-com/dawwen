// SPDX-License-Identifier: AGPL-3.0-only
// The deterministic pre-pass of F2.2 Behavior 1 with its Franco step (Behavior 2a, T2.2-12): `prepassArabic` and
// `francoToArabic` live in core, the detector in `packages/i18n`, and core imports neither of the others (02 §1), so
// they meet here. The cleanup stage (T2.2-04) writes `prepassText(raw).text` as `text_clean` when `text.cleanup` is
// skipped, rejected or failed, and typed captures (Behavior 5) get only this; the meaning guard (T2.2-05) folds both
// sides with `foldFranco`.
import {
  type FrancoRenderOptions,
  type FrancoRendering,
  francoToArabic,
  normalizeArabic,
  prepassArabic,
} from '@dawwen/core';
import { detectFranco, type FrancoOptions, type FrancoSpan } from '@dawwen/i18n';

/** The workspace glossary for the English guard, and the tenant's aliases for names. */
export interface FrancoTextOptions extends FrancoOptions, FrancoRenderOptions {}

export interface FrancoText extends FrancoRendering {
  /** The Franco spans of the input (`franco_spans` before rendering), with their offsets in it. */
  readonly spans: readonly FrancoSpan[];
}

/** Detects the Franco spans of `text` and renders them (Behavior 2 then 2a); text outside them is not touched. */
export function renderFranco(text: string, options: FrancoTextOptions = {}): FrancoText {
  const { spans } = detectFranco(text, options);
  return { ...francoToArabic(text, spans, options), spans };
}

/**
 * The whole deterministic pre-pass (Behavior 1): `prepassArabic`, then the Franco rendering. Its `text` is Arabic-script
 * except for English words and the `unrendered` Franco words, which stay Latin. Offsets in the result are offsets in
 * the pre-passed text, not in `raw`.
 */
export const prepassText = (raw: string, options: FrancoTextOptions = {}): FrancoText =>
  renderFranco(prepassArabic(raw), options);

/**
 * The Franco fold of the meaning guard (Behavior 4): the pre-pass, the Franco rendering, then the letter folding of
 * `normalizeArabic`, so "7assan" and "حسن", or "bokra" and "بكره", fold to the same words and are not edits.
 */
export const foldFranco = (text: string, options: FrancoTextOptions = {}): string =>
  normalizeArabic(prepassText(text, options).text);
