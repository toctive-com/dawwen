// SPDX-License-Identifier: AGPL-3.0-only
// The player of the morning brief (E5 F5.2 Behavior 6, T5.2-06): play and pause, the previous and next part, the speed,
// where the audio is, the parts as chapters with their transcript, the sentence being read lit up, and "رد". It shows
// and reports presses; the screen plays the audio and decides where it goes (`briefTimeline` of core).
import type { Direction, Numerals } from '@dawwen/i18n';
import { Pressable, StyleSheet, View } from 'react-native';
import { textAlignOf, useDirection } from '../direction.js';
import { Icon } from '../icons/icon.js';
import { useAccent, useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { Button } from './button.js';
import { formatElapsed } from './recording-timer.js';
import { SegmentedControl } from './segmented-control.js';
import { Text } from './text.js';

export interface BriefPlayerChapter {
  /** The name of the part, such as «المواعيد». */
  title: string;
  startMs: number;
  sentences: readonly string[];
}

export interface BriefPlayerTexts {
  /** The name of the whole player, for screen readers. */
  player: string;
  play: string;
  pause: string;
  previous: string;
  next: string;
  speed: string;
  /** "1:05 of 2:00", said by screen readers for the time. */
  position: string;
  transcript: string;
  /** «رد»: replying to the brief by voice. */
  reply: string;
}

export interface BriefPlayerProps {
  chapters: readonly BriefPlayerChapter[];
  /** The chapter and sentence being read; -1 for none. */
  place: { chapter: number; sentence: number };
  positionMs: number;
  durationMs: number;
  isPlaying: boolean;
  /** Without audio (a text-only brief, or audio that is not on the device) only the transcript and "رد" show. */
  hasAudio: boolean;
  speed: number;
  speeds: readonly { value: number; label: string }[];
  /** The language of the brief, which may not be the one of the interface: an Arabic brief reads from the right. */
  transcriptDirection: Direction;
  numerals?: Numerals;
  texts: BriefPlayerTexts;
  /** A line above the transcript, such as why there is no audio. */
  notice?: string | undefined;
  onPlayPause: () => void;
  onSkip: (towards: 'previous' | 'next') => void;
  onSpeed: (speed: number) => void;
  onChapter: (index: number) => void;
  /** Absent while replying is not possible: the button is not shown. */
  onReply?: (() => void) | undefined;
}

export function BriefPlayer({
  chapters,
  place,
  positionMs,
  durationMs,
  isPlaying,
  hasAudio,
  speed,
  speeds,
  transcriptDirection,
  numerals = 'latn',
  texts,
  notice,
  onPlayPause,
  onSkip,
  onSpeed,
  onChapter,
  onReply,
}: BriefPlayerProps) {
  const { colors } = useTheme();
  return (
    <View role="region" aria-label={texts.player} style={styles.player} testID="brief-player">
      {hasAudio && (
        <View
          style={[styles.controls, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <Progress
            positionMs={positionMs}
            durationMs={durationMs}
            numerals={numerals}
            label={texts.position}
          />
          <Transport
            isPlaying={isPlaying}
            texts={texts}
            onPlayPause={onPlayPause}
            onSkip={onSkip}
          />
          <SegmentedControl
            label={texts.speed}
            options={speeds.map((option) => ({ value: String(option.value), label: option.label }))}
            value={String(speed)}
            onChange={(value) => {
              onSpeed(Number(value));
            }}
            testID="brief-speed"
          />
        </View>
      )}
      {notice !== undefined && (
        <Text color="muted" testID="brief-notice">
          {notice}
        </Text>
      )}
      {onReply && (
        <View style={styles.reply}>
          <Button
            kind={hasAudio ? 'secondary' : 'primary'}
            icon="mic"
            label={texts.reply}
            onPress={onReply}
            testID="brief-reply"
          />
        </View>
      )}
      <Transcript
        chapters={chapters}
        place={place}
        direction={transcriptDirection}
        numerals={numerals}
        label={texts.transcript}
        onChapter={onChapter}
      />
    </View>
  );
}

/** Time goes from left to right in both languages (docs/design-system.md), so the bar and the times do not turn. */
function Progress({
  positionMs,
  durationMs,
  numerals,
  label,
}: {
  positionMs: number;
  durationMs: number;
  numerals: Numerals;
  label: string;
}) {
  const { colors } = useTheme();
  const { accent } = useAccent();
  const share = durationMs > 0 ? Math.min(Math.max(positionMs / durationMs, 0), 1) : 0;
  return (
    <View style={styles.progress}>
      <View
        accessible
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={Math.round(durationMs / 1000)}
        aria-valuenow={Math.round((share * durationMs) / 1000)}
        aria-valuetext={label}
        style={[styles.track, { backgroundColor: colors.border }]}
        testID="brief-progress"
      >
        <View
          style={[styles.fill, { width: `${String(share * 100)}%`, backgroundColor: accent }]}
        />
      </View>
      <View style={styles.times} aria-hidden>
        <Text variant="caption" color="muted" style={styles.digits} testID="brief-elapsed">
          {formatElapsed(positionMs, numerals)}
        </Text>
        <Text variant="caption" color="muted" style={styles.digits} testID="brief-duration">
          {formatElapsed(durationMs, numerals)}
        </Text>
      </View>
    </View>
  );
}

function Transport({
  isPlaying,
  texts,
  onPlayPause,
  onSkip,
}: {
  isPlaying: boolean;
  texts: BriefPlayerTexts;
  onPlayPause: () => void;
  onSkip: (towards: 'previous' | 'next') => void;
}) {
  const { colors } = useTheme();
  const { accent, onAccent } = useAccent();
  return (
    // The buttons of sound keep their places in both languages, like the time (docs/design-system.md, "Icons").
    <View style={styles.transport}>
      <Pressable
        role="button"
        aria-label={texts.previous}
        onPress={() => {
          onSkip('previous');
        }}
        style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
        testID="brief-previous"
      >
        <Icon name="skip-back" size={28} color={colors.text} />
      </Pressable>
      <Pressable
        role="button"
        aria-label={isPlaying ? texts.pause : texts.play}
        onPress={onPlayPause}
        style={({ pressed }) => [
          styles.play,
          { backgroundColor: accent },
          pressed && styles.pressed,
        ]}
        testID="brief-play"
      >
        <Icon name={isPlaying ? 'pause' : 'play'} size={32} color={onAccent} />
      </Pressable>
      <Pressable
        role="button"
        aria-label={texts.next}
        onPress={() => {
          onSkip('next');
        }}
        style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
        testID="brief-next"
      >
        <Icon name="skip-forward" size={28} color={colors.text} />
      </Pressable>
    </View>
  );
}

/**
 * Each part is a button that goes to it, named by what it shows (its title and time, WCAG 2.5.3), followed by its text. The sentence being read is lit, and the part being read
 * is `aria-current`. The text keeps the direction of the brief's language.
 */
function Transcript({
  chapters,
  place,
  direction,
  numerals,
  label,
  onChapter,
}: {
  chapters: readonly BriefPlayerChapter[];
  place: { chapter: number; sentence: number };
  direction: Direction;
  numerals: Numerals;
  label: string;
  onChapter: (index: number) => void;
}) {
  const { colors } = useTheme();
  const { accent, onAccent } = useAccent();
  const around = useDirection();
  const own = { writingDirection: direction, textAlign: textAlignOf(direction, around) } as const;
  return (
    <View style={styles.transcript} testID="brief-transcript">
      <Text variant="label" color="muted" isHeading>
        {label}
      </Text>
      {chapters.map((chapter, index) => {
        const isCurrent = index === place.chapter;
        return (
          <View key={index} style={styles.chapter} testID={`brief-chapter-${String(index)}`}>
            <Pressable
              role="button"
              aria-current={isCurrent}
              onPress={() => {
                onChapter(index);
              }}
              style={({ pressed }) => [
                styles.chapterButton,
                { borderColor: isCurrent ? accent : colors.border },
                pressed && styles.pressed,
              ]}
              testID={`brief-chapter-go-${String(index)}`}
            >
              <Text variant="label" color={isCurrent ? 'text' : 'muted'} style={styles.grow}>
                {chapter.title}
              </Text>
              <Text variant="caption" color="muted" style={styles.digits}>
                {formatElapsed(chapter.startMs, numerals)}
              </Text>
            </Pressable>
            <Text isContent style={own} testID={`brief-text-${String(index)}`}>
              {chapter.sentences.map((sentence, at) => {
                const isLit = isCurrent && at === place.sentence;
                return (
                  <Text
                    key={at}
                    isContent
                    style={[own, isLit && { backgroundColor: accent, color: onAccent }]}
                    {...(isLit && { testID: 'brief-lit' })}
                  >
                    {at > 0 ? ` ${sentence}` : sentence}
                  </Text>
                );
              })}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  player: { gap: SPACING.lg },
  controls: {
    gap: SPACING.md,
    padding: SPACING.lg,
    borderWidth: 1,
    borderRadius: RADII.lg,
  },
  progress: { gap: SPACING.xs, direction: 'ltr' },
  track: { height: 6, borderRadius: RADII.full, overflow: 'hidden' },
  // Time fills from the left in both languages; `start` would follow the interface, whatever the box's direction.
  // eslint-disable-next-line dawwen/logical-styles -- the time line of the audio stays on its side (docs/design-system.md)
  fill: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  times: { flexDirection: 'row', justifyContent: 'space-between', direction: 'ltr' },
  digits: { direction: 'ltr', writingDirection: 'ltr', fontVariant: ['tabular-nums'] },
  transport: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xl,
    direction: 'ltr',
  },
  skip: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  play: {
    width: 64,
    height: 64,
    borderRadius: RADII.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
  reply: { flexDirection: 'row' },
  transcript: { gap: SPACING.md },
  chapter: { gap: SPACING.sm },
  chapterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: 48,
    paddingHorizontal: SPACING.md,
    borderBottomWidth: 2,
  },
  grow: { flex: 1 },
});
