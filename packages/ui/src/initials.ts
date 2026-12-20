// SPDX-License-Identifier: AGPL-3.0-only
// Without \p{Lm}: ـ and ʿ are letters for Unicode, but not for a name.
const LETTER = /[\p{Lo}\p{Lu}\p{Ll}\p{Lt}]/u;
const ARABIC = /\p{Script=Arabic}/u;

/**
 * The first letters of the first two words: "حسن علي" → "ح ع", "Ahmed Samir" → "AS". The space keeps Arabic letters from
 * joining. Empty when the name has no letters.
 */
export function initialsOf(name: string): string {
  const letters = name
    .normalize('NFC')
    .split(/\s+/)
    .map((word) => LETTER.exec(word)?.[0])
    .filter((letter) => letter !== undefined)
    .slice(0, 2);
  return letters.some((letter) => ARABIC.test(letter))
    ? letters.join(' ')
    : letters.join('').toUpperCase();
}
