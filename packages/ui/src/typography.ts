// SPDX-License-Identifier: AGPL-3.0-only
// The typeface (D-060). docs/plan F0.2: Arabic needs more height than Latin, and letters must stay joined.

export type Script = 'arabic' | 'latin';

/** The only weights in the app. Another number would look bold or thin in a way that the typeface does not have. */
export const FONT_WEIGHTS = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
} as const;

export type FontWeight = keyof typeof FONT_WEIGHTS;

const FAMILIES: Record<Script, string> = {
  arabic: 'IBM Plex Sans Arabic',
  latin: 'IBM Plex Sans',
};

/** Until the fonts have loaded, and for other scripts. */
const FALLBACK = "system-ui, 'Segoe UI', 'Noto Sans Arabic', sans-serif";

/**
 * The files ask for 1.5 and 1.3. The extra space holds the marks of everyday text; docs/design-system.md lists the words
 * that still reach out of the line.
 */
const LINE_HEIGHTS: Record<Script, number> = { arabic: 1.65, latin: 1.4 };
/** Arabic gets small and dense below this. */
const MIN_ARABIC_SIZE = 15;

const ARABIC = /\p{Script=Arabic}/u;
const LETTER = /\p{L}/u;

/**
 * One Arabic letter is enough: the Arabic font also has Latin letters, and the Latin one has no Arabic. A text without
 * letters, such as an amount or a time, looks like the rest of the interface (F0.2 AC 7).
 */
export function scriptOf(text: string, interfaceScript: Script): Script {
  if (ARABIC.test(text)) return 'arabic';
  return LETTER.test(text) ? 'latin' : interfaceScript;
}

export interface FontStyle {
  fontFamily: string;
  fontWeight: (typeof FONT_WEIGHTS)[FontWeight];
  fontSize: number;
  lineHeight: number;
}

export interface FontOptions {
  script: Script;
  size: number;
  weight?: FontWeight;
  /** Browsers choose a font for each letter from a list. Phones take one name. */
  web: boolean;
}

/** There is no letter spacing and no italic here on purpose: both break Arabic. */
export function fontStyle({ script, size, weight = 'regular', web }: FontOptions): FontStyle {
  const other = script === 'arabic' ? 'latin' : 'arabic';
  const fontSize = script === 'arabic' ? Math.max(size, MIN_ARABIC_SIZE) : size;
  return {
    fontFamily: web ? `'${FAMILIES[script]}', '${FAMILIES[other]}', ${FALLBACK}` : FAMILIES[script],
    fontWeight: FONT_WEIGHTS[weight],
    fontSize,
    lineHeight: Math.round(fontSize * LINE_HEIGHTS[script]),
  };
}
