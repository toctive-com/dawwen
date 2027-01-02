// SPDX-License-Identifier: AGPL-3.0-only
// The morning brief of a day, `dawwen://brief/:date?autoplay=1` (E5 F5.2 Behavior 6, T5.2-06): the player with its
// chapters and transcript, or why there is nothing to play yet. The brief comes down with the sync (last 30 days), so
// the screen works offline; what was heard goes back with `brief.markPlayed`, offline too.
import {
  BRIEF_SPEEDS,
  type BriefChapter,
  type BriefSectionKind,
  CommandError,
  isBriefSpeed,
  markBriefPlayed,
} from '@dawwen/core';
import { DEFAULT_ZONE } from '@dawwen/core/zone';
import { errorText, type MessageKey } from '@dawwen/i18n';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { Skeleton, SPACING, Text, useToast } from '@dawwen/ui';
import { BriefPlayer, type BriefPlayerChapter, formatElapsed } from '@dawwen/ui/brief';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { READER_QUERY, useReaderFormat } from '../notifications/unread';
import { DestinationScreen } from '../shell/screen';
import { useBriefAudio } from './audio';
import { briefAudioSource } from './audio-source';
import { BRIEF_QUERY, type BriefRow, briefDayOf, scriptOf } from './brief-row';
import { useBriefPlayback } from './playback';
import { replyToBrief } from './reply';

const SECTION_TITLES: Readonly<Record<BriefSectionKind, MessageKey>> = {
  greeting: 'brief.section_greeting',
  weather: 'brief.section_weather',
  top3: 'brief.section_top3',
  fixed_points: 'brief.section_fixed_points',
  deadlines: 'brief.section_deadlines',
  waiting_for: 'brief.section_waiting_for',
  risk: 'brief.section_risk',
  question: 'brief.section_question',
};

/** Why a brief that the device holds has nothing to play: it is on its way, or it failed. */
const WAITING: Readonly<Partial<Record<BriefRow['status'], MessageKey>>> = {
  scheduled: 'brief.not_ready',
  scripting: 'brief.not_ready',
  synthesizing: 'brief.not_ready',
  failed: 'brief.failed',
};

interface ReaderRow {
  timezone: string | null;
  numerals: string | null;
}

export function BriefScreen({ date, autoplay }: { date: string | undefined; autoplay: boolean }) {
  const client = useSyncClient();
  if (!client) {
    return (
      <DestinationScreen id="brief" isBelowTab>
        <Loading />
      </DestinationScreen>
    );
  }
  return <Brief param={date} autoplay={autoplay} />;
}

function Brief({ param, autoplay }: { param: string | undefined; autoplay: boolean }) {
  const { t } = useI18n();
  const reader = useQuery<ReaderRow>(READER_QUERY);
  const [now] = useState(() => new Date());
  const day = briefDayOf(param, now, reader.data[0]?.timezone ?? DEFAULT_ZONE);
  const briefs = useQuery<BriefRow>(BRIEF_QUERY, [day ?? '']);
  const brief = briefs.data[0];

  if (reader.isLoading || briefs.isLoading) {
    return (
      <DestinationScreen id="brief" isBelowTab>
        <Loading />
      </DestinationScreen>
    );
  }
  // No brief for the day (or a link with no day): the registered empty state leads back to Today.
  if (day === undefined || !brief) return <DestinationScreen id="brief" isBelowTab />;
  const waiting = WAITING[brief.status];
  return (
    <DestinationScreen id="brief" isBelowTab>
      {waiting ? (
        <Text color="muted" testID="brief-waiting">
          {t(waiting)}
        </Text>
      ) : (
        // A new brief (another day) is a new player: its audio and what was heard start again.
        <Player
          key={brief.id}
          brief={brief}
          autoplay={autoplay}
          numerals={reader.data[0]?.numerals === 'arab' ? 'arab' : 'latn'}
        />
      )}
    </DestinationScreen>
  );
}

function Player({
  brief,
  autoplay,
  numerals,
}: {
  brief: BriefRow;
  autoplay: boolean;
  numerals: 'arab' | 'latn';
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useSyncClient();
  const toast = useToast();
  const [script] = useState(() => scriptOf(brief));
  const isTextOnly = brief.status === 'text_only';
  const source = isTextOnly ? null : briefAudioSource(brief);
  const audio = useBriefAudio(source);
  const hasAudio = source !== null && audio.error === null;
  const playback = useBriefPlayback({
    script,
    durationMs: brief.duration_ms,
    listenedMs: brief.listened_ms ?? 0,
    audio,
    autoplay: autoplay && hasAudio,
    isTextOnly,
    report: (listened_ms) => {
      client?.write(markBriefPlayed, { id: brief.id, listened_ms }).catch((failure: unknown) => {
        const code = failure instanceof CommandError ? failure.code : 'E_INTERNAL';
        toast.show({ message: errorText(i18n, code), tone: 'danger' });
      });
    },
  });

  const { format } = useReaderFormat();
  const titleOf = (chapter: BriefChapter) =>
    chapter.kind === null
      ? t('brief.section_other', { number: chapter.index + 1 })
      : t(SECTION_TITLES[chapter.kind]);
  const chapters: BriefPlayerChapter[] = playback.chapters.map((chapter) => ({
    title: titleOf(chapter),
    startMs: chapter.startMs,
    sentences: chapter.sentences.map((sentence) => sentence.text),
  }));
  const notice = isTextOnly
    ? t('brief.text_only')
    : source === null
      ? t('brief.no_audio')
      : audio.error !== null
        ? t('brief.audio_error')
        : undefined;

  return (
    <View style={styles.page}>
      <BriefPlayer
        chapters={chapters}
        place={hasAudio ? playback.place : { chapter: -1, sentence: -1 }}
        positionMs={playback.positionMs}
        durationMs={playback.durationMs}
        isPlaying={playback.isPlaying}
        hasAudio={hasAudio}
        speed={playback.speed}
        speeds={BRIEF_SPEEDS.map((value) => ({
          value,
          label: t('brief.speed_value', { speed: format.number(value) }),
        }))}
        transcriptDirection={brief.locale === 'ar' ? 'rtl' : 'ltr'}
        numerals={numerals}
        texts={{
          player: t('brief.player'),
          play: t('brief.play'),
          pause: t('brief.pause'),
          previous: t('brief.previous'),
          next: t('brief.next'),
          speed: t('brief.speed'),
          position: t('brief.position_value', {
            elapsed: formatElapsed(playback.positionMs, numerals),
            total: formatElapsed(playback.durationMs, numerals),
          }),
          transcript: t('brief.transcript'),
          reply: t('brief.reply'),
        }}
        notice={notice}
        onPlayPause={playback.playPause}
        onSkip={playback.skip}
        onSpeed={(speed) => {
          if (isBriefSpeed(speed)) playback.setSpeed(speed);
        }}
        onChapter={playback.goTo}
        onReply={() => {
          playback.pause();
          replyToBrief();
        }}
      />
    </View>
  );
}

function Loading() {
  return (
    <View aria-busy style={styles.page}>
      <Skeleton height={160} />
      <Skeleton height={24} />
      <Skeleton height={24} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: SPACING.lg },
});
