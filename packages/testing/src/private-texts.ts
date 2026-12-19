// SPDX-License-Identifier: AGPL-3.0-only
/** Made-up words and numbers of every kind that a note can contain. None of them may reach a log (06-quality §8.5). */
export const PRIVATE_TEXTS = {
  arabic: 'كلّم المورد بكرة الصبح',
  franco: 'kallem el mowared bokra el sobh',
  english: 'ask Mona about the contract',
  phone: '01012345678',
  'phone with spaces': '+20 101 234 5678',
  'phone in Arabic digits': '٠١٠١٢٣٤٥٦٧٨',
  'national id': '29001011234567',
  email: 'mona@example.com',
} as const;

/** Without the short words, which also occur elsewhere, and without numbers, which random ids can contain. */
const wordsOf = (text: string) =>
  text.split(' ').filter((word) => word.length > 3 && !/^\d+$/.test(word));

/** How a text can look inside JSON or an address. */
const formsOf = (text: string) => [
  text,
  JSON.stringify(text).slice(1, -1),
  text.replace(/[^ -~]/g, (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, '0')}`),
  encodeURIComponent(text),
  encodeURIComponent(text).replaceAll('%20', '+'),
];

/** The names of the private texts that are in `output`, whole or as one of their words. */
export function findPrivateTexts(output: string): string[] {
  return Object.entries(PRIVATE_TEXTS)
    .filter(([, text]) =>
      [text, ...wordsOf(text)].flatMap(formsOf).some((form) => output.includes(form)),
    )
    .map(([name]) => name);
}
