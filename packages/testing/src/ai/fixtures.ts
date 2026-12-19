// SPDX-License-Identifier: AGPL-3.0-only
// Synthetic Egyptian-Arabic fixtures. Never put real recordings or real personal data here.
export interface LlmFixture {
  /** Task key of the model registry, for example "extract.items". */
  task: string;
  input: unknown;
  output: unknown;
}
export interface SttFixture {
  /** Name passed to `fixtureAudio()`. */
  audio: string;
  text: string;
}
export interface TtsFixture {
  text: string;
}

export const llmFixtures: LlmFixture[] = [
  {
    task: 'extract.items',
    input: { transcript: 'فكرني أكلم المورد بكرة الساعة ٣ عشان طلبية المطعم' },
    output: {
      items: [
        {
          title: 'أكلم المورد بخصوص طلبية المطعم',
          workspace: 'مطعم زايد',
          due: { expression: 'بكرة الساعة ٣' },
        },
      ],
    },
  },
  {
    task: 'extract.items',
    input: { transcript: 'لازم نعمل review للـ website بتاع Toctive الأسبوع الجاي، ده مهم جدا' },
    output: {
      items: [
        {
          title: 'مراجعة الـ website بتاع Toctive',
          workspace: 'Toctive',
          priority: 'high',
          due: { expression: 'الأسبوع الجاي' },
        },
      ],
    },
  },
];

export const sttFixtures: SttFixture[] = [
  { audio: 'supplier-call', text: 'فكرني أكلم المورد بكرة الساعة ٣ عشان طلبية المطعم' },
  {
    audio: 'website-review',
    text: 'لازم نعمل review للـ website بتاع Toctive الأسبوع الجاي، ده مهم جدا',
  },
];

export const ttsFixtures: TtsFixture[] = [{ text: 'صباح الخير! عندك تلات حاجات مهمة النهارده.' }];
