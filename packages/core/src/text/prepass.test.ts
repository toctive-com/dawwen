// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { normalizeArabic } from './normalize.js';
import { prepassArabic } from './prepass.js';

// F2.2 Behavior 1: the pre-pass for stored and shown text.
test.each([
  // Digits.
  ['الساعة ٣ و٤٥', 'الساعة 3 و45'],
  ['فرع ۱۲', 'فرع 12'],
  ['2026', '2026'],
  // Tatweel and harakat.
  ['المطـــعم', 'المطعم'],
  ['الْمَطْعَمُ', 'المطعم'],
  ['مرتّبات', 'مرتبات'],
  ['هٰذا', 'هذا'],
  // Letters stretched for emphasis are kept twice; ordinary doubles and other scripts stay.
  ['كتييييير', 'كتيير'],
  ['هههههه', 'هه'],
  ['ليييه', 'لييه'],
  ['شدد', 'شدد'],
  ['Zzzz 1000', 'Zzzz 1000'],
  // NFC, not NFKC: letters keep the form they were typed in.
  ['cafe\u0301', 'café'],
  ['\uFEFB', '\uFEFB'],
  // Letters that comparing folds stay as written.
  ['أحمد إسلام فاتورة مستشفى', 'أحمد إسلام فاتورة مستشفى'],
  // Arabic punctuation after Arabic words.
  ['ليه?', 'ليه؟'],
  ['تمام , ماشي', 'تمام، ماشي'],
  ['أولا; ثانيا', 'أولا؛ ثانيا'],
  ['إيه ⸮', 'إيه؟'],
  ['ليه ؟', 'ليه؟'],
  ['Why? ok, fine; yes', 'Why? ok, fine; yes'],
  ['meeting مع el client?', 'meeting مع el client?'],
  ['1,000 جنيه', '1,000 جنيه'],
  // Spaces.
  ['  اشتري   لبن\tو عيش  ', 'اشتري لبن و عيش'],
  ['سطر أول  \n  سطر تاني', 'سطر أول\nسطر تاني'],
  ['', ''],
])('%j → %j', (raw, clean) => {
  expect(prepassArabic(raw)).toBe(clean);
});

test('the pre-pass does not change what text folds to', () => {
  for (const text of ['الْمَطْعَمُ، ليه?', 'فاتورة ٤٥٢', 'كتيير', 'أحمد  إسلام']) {
    expect(normalizeArabic(prepassArabic(text))).toBe(
      normalizeArabic(text).replace(/[,?]/g, (sign) => (sign === ',' ? '،' : '؟')),
    );
  }
});

test('the pre-pass is idempotent', () => {
  for (const text of ['كتييييير ليه ?', 'الْمَطْعَمُ ، ١٢', ' a  \n b ']) {
    expect(prepassArabic(prepassArabic(text))).toBe(prepassArabic(text));
  }
});
