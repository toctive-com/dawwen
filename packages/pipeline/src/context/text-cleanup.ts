// SPDX-License-Identifier: AGPL-3.0-only
// The context of `text.cleanup` (03-ai §1.2, F2.2 Behavior 3): the workspace glossary in the system prompt and the raw
// text in a delimited block (§7.3 rules 3 and 6) that says whether it was spoken or typed. The raw text goes unredacted
// (§7.4: the meaning guard compares numbers before and after). The stage (T2.2-04) decides when to call: not for
// captures under 15 words (§2.1), and it checks the answer with the meaning guard and aligns it in code.
import { loadPrompt, type Message, type Prompt, renderPrompt } from '@dawwen/ai';
import type { VocabularyTerm } from '@dawwen/core';
import { delimit, type DelimitOptions, isThirdParty, type Provenance } from './delimit.js';

export const CLEANUP_PROMPT_VERSION = '1';

/** 03-ai §3.4: the top ≤ 100 terms; the caller orders them, strongest first. */
export const MAX_GLOSSARY_TERMS = 100;

export interface CleanupInput {
  /** The raw transcript or typed text, after the deterministic pre-pass. Never blank. */
  raw: string;
  /** `typed` text keeps its fillers and self-corrections (F2.2 Behavior 5). */
  source: 'voice' | 'typed';
  /** Of the capture (02 §2.5). Anything but `self` goes into the `<external_content>` block. */
  provenance: Provenance;
  /**
   * `workspaces.vocabulary` of the capture's workspace. Terms first learned from someone else's text must be confirmed
   * by the owner before they get here (03-ai §3.4 provenance gate): the caller filters them.
   */
  vocabulary: readonly VocabularyTerm[];
}

export interface CleanupRequest {
  messages: Message[];
  /** For `ChatRequest.thirdParty`: someone else's text goes only to providers that keep nothing. */
  thirdParty: boolean;
  promptVersion: string;
}

let cached: Prompt | undefined;
const prompt = () => (cached ??= loadPrompt('text.cleanup', CLEANUP_PROMPT_VERSION));

/** One line per term: the separators of the format never appear inside a value. */
const oneLine = (value: string) =>
  value
    .replace(/[\r\n|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** `<term>|<kind>|variants: a, b`, one line per term; terms that clean to nothing are left out. */
export function glossaryLines(vocabulary: readonly VocabularyTerm[]): string[] {
  const lines: string[] = [];
  for (const { term, kind, variants } of vocabulary) {
    if (lines.length >= MAX_GLOSSARY_TERMS) break;
    const name = oneLine(term);
    if (!name) continue;
    const others = variants
      .map((variant) => oneLine(variant.replace(/[,،]/g, ' ')))
      .filter((variant) => variant && variant !== name);
    lines.push([name, kind, `variants: ${others.join(', ')}`].join('|'));
  }
  return lines;
}

export function renderCleanupRequest(
  input: CleanupInput,
  options: DelimitOptions = {},
): CleanupRequest {
  // The answer's `clean` is never empty (CleanupResult), so blank text has nothing to clean: the stage skips it.
  if (input.raw.trim() === '') throw new Error('text.cleanup: the raw text is blank');
  const system = renderPrompt(prompt(), {
    glossary: glossaryLines(input.vocabulary).join('\n') || '(none)',
  });
  return {
    messages: [
      { role: 'system', content: system },
      {
        role: 'user',
        content: delimit(input.raw, 'transcript', input.provenance, {
          ...options,
          attributes: { source: input.source },
        }),
      },
    ],
    thirdParty: isThirdParty(input.provenance),
    promptVersion: CLEANUP_PROMPT_VERSION,
  };
}
