// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from 'react';
import { type BriefPlayerChapter, BriefPlayer, type BriefPlayerTexts } from '../src/brief.js';
import { Column } from './layout.js';
import { nothing, useTexts } from './texts.js';

export default { title: 'Brief' };

const SPEEDS = [1, 1.25, 1.5] as const;
const speeds = SPEEDS.map((value) => ({ value, label: `${String(value)}×` }));

/** Made-up briefs in both languages, with their parts as the brief screen gives them. */
function useBrief(): { texts: BriefPlayerTexts; chapters: BriefPlayerChapter[]; notice: string } {
  return useTexts({
    ar: {
      texts: {
        player: 'مشغّل الملخص',
        play: 'تشغيل',
        pause: 'إيقاف مؤقت',
        previous: 'الجزء السابق',
        next: 'الجزء التالي',
        speed: 'السرعة',
        position: '0:40 من 1:58',
        transcript: 'النص',
        reply: 'رد',
      },
      chapters: [
        {
          title: 'صباح الخير',
          startMs: 0,
          sentences: ['صباح الخير يا سامي.', 'النهارده الحد 12 يناير، 23 رجب.'],
        },
        {
          title: 'أهم 3 حاجات',
          startMs: 18_000,
          sentences: [
            'أولًا كلّم المورد عن فاتورة الـ invoice.',
            'بعدها راجع عرض السعر.',
            'وآخر حاجة ابعت التقرير لـ Ahmed.',
          ],
        },
        {
          title: 'سؤال',
          startMs: 105_000,
          sentences: ['تحب نبدأ بإيه؟'],
        },
      ],
      notice: 'صوت الملخص لسه مش على الجهاز ده. النص موجود تحت.',
    },
    en: {
      texts: {
        player: 'Brief player',
        play: 'Play',
        pause: 'Pause',
        previous: 'Previous part',
        next: 'Next part',
        speed: 'Speed',
        position: '0:40 of 1:58',
        transcript: 'Transcript',
        reply: 'Reply',
      },
      chapters: [
        {
          title: 'Good morning',
          startMs: 0,
          sentences: ['Good morning, Sami.', 'Today is Sunday, January 12.'],
        },
        {
          title: 'Top 3',
          startMs: 18_000,
          sentences: [
            'First, call the supplier about the invoice.',
            'Then review the quote from حسن.',
            'Last, send the report.',
          ],
        },
        {
          title: 'Question',
          startMs: 105_000,
          sentences: ['Where do you want to start?'],
        },
      ],
      notice: "The brief's audio isn't on this device yet. The transcript is below.",
    },
  });
}

const direction = (texts: BriefPlayerTexts) => (texts.play === 'Play' ? 'ltr' : 'rtl');

/** Halfway through the second part, at 1.25×: its second sentence is lit. */
export function Playing() {
  const { texts, chapters } = useBrief();
  return (
    <Column>
      <BriefPlayer
        chapters={chapters}
        place={{ chapter: 1, sentence: 1 }}
        positionMs={40_000}
        durationMs={118_000}
        isPlaying
        hasAudio
        speed={1.25}
        speeds={speeds}
        transcriptDirection={direction(texts)}
        texts={texts}
        onPlayPause={nothing}
        onSkip={nothing}
        onSpeed={nothing}
        onChapter={nothing}
        onReply={nothing}
      />
    </Column>
  );
}

/** A text-only brief, or one whose audio is not on the device: the transcript and "رد". */
export function TextOnly() {
  const { texts, chapters, notice } = useBrief();
  return (
    <Column>
      <BriefPlayer
        chapters={chapters}
        place={{ chapter: -1, sentence: -1 }}
        positionMs={0}
        durationMs={0}
        isPlaying={false}
        hasAudio={false}
        speed={1}
        speeds={speeds}
        transcriptDirection={direction(texts)}
        texts={texts}
        notice={notice}
        onPlayPause={nothing}
        onSkip={nothing}
        onSpeed={nothing}
        onChapter={nothing}
        onReply={nothing}
      />
    </Column>
  );
}

/** Try it: play, change the speed and jump between the parts. */
export function TryIt() {
  const { texts, chapters } = useBrief();
  const [isPlaying, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [chapter, setChapter] = useState(0);
  const go = (index: number) => {
    setChapter(Math.min(Math.max(index, 0), chapters.length - 1));
  };
  return (
    <Column>
      <BriefPlayer
        chapters={chapters}
        place={{ chapter, sentence: 0 }}
        positionMs={chapters[chapter]?.startMs ?? 0}
        durationMs={118_000}
        isPlaying={isPlaying}
        hasAudio
        speed={speed}
        speeds={speeds}
        transcriptDirection={direction(texts)}
        texts={texts}
        onPlayPause={() => {
          setPlaying(!isPlaying);
        }}
        onSkip={(towards) => {
          go(chapter + (towards === 'next' ? 1 : -1));
        }}
        onSpeed={setSpeed}
        onChapter={go}
        onReply={nothing}
      />
    </Column>
  );
}
