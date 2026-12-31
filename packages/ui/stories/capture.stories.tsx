// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from 'react';
import {
  CAPTURE_STATUSES,
  type CaptureStatus,
  CaptureStatusBadge,
  type RecordState,
  RecordButton,
  RecordingTimer,
  Waveform,
} from '../src/capture.js';
import { Text } from '../src/index.js';
import { Column, Row } from './layout.js';
import { nothing, useTexts } from './texts.js';

export default { title: 'Capture' };

const STATES: readonly RecordState[] = ['idle', 'holding', 'recording', 'locked'];

/** A fixed shape, so the picture is the same every time. */
const LEVELS = Array.from({ length: 40 }, (_, index) => (Math.sin(index / 2.5) + 1) / 2);

export function Recording() {
  const texts = useTexts({
    ar: {
      record: 'سجّل ملاحظة صوتية',
      level: 'مستوى الصوت',
      time: 'مدة التسجيل',
      states: { idle: 'جاهز', holding: 'ماسك', recording: 'بيسجّل', locked: 'مقفول' },
    },
    en: {
      record: 'Record a voice note',
      level: 'Sound level',
      time: 'Recording time',
      states: { idle: 'Ready', holding: 'Holding', recording: 'Recording', locked: 'Locked' },
    },
  });
  return (
    <Column>
      <Row>
        {STATES.map((state) => (
          <Column key={state}>
            <RecordButton
              state={state}
              label={texts.record}
              onPressIn={nothing}
              onRelease={nothing}
              onToggle={nothing}
            />
            <Text variant="caption">{texts.states[state]}</Text>
          </Column>
        ))}
      </Row>
      <Row>
        <RecordingTimer label={texts.time} elapsedMs={65_000} />
        <Waveform label={texts.level} levels={LEVELS} />
      </Row>
      <Row>
        <RecordingTimer label={texts.time} elapsedMs={25 * 60_000 + 3_000} />
        <Waveform label={texts.level} levels={LEVELS.slice(0, 12)} isPaused />
      </Row>
    </Column>
  );
}

export function States() {
  const texts = useTexts<Record<CaptureStatus, string>>({
    ar: {
      local: 'محفوظ على الجهاز',
      uploading: 'بيترفع 40%',
      processing: 'بيتفهم…',
      filed: 'اتسجّل في الشغل',
      needs_review: 'محتاج مراجعتك',
      failed: 'معرفناش نفهمه — جرّب تاني',
    },
    en: {
      local: 'Saved on this device',
      uploading: 'Uploading 40%',
      processing: 'Understanding…',
      filed: 'Filed in Work',
      needs_review: 'Needs your review',
      failed: 'We couldn’t understand it — try again',
    },
  });
  return (
    <Column>
      {CAPTURE_STATUSES.map((status) => (
        <CaptureStatusBadge key={status} status={status} label={texts[status]} />
      ))}
    </Column>
  );
}

/** Try it: a tap records hands-free, a hold records while held. */
export function TryIt() {
  const [state, setState] = useState<RecordState>('idle');
  const label = useTexts({ ar: 'سجّل ملاحظة صوتية', en: 'Record a voice note' });
  return (
    <Column>
      <RecordButton
        state={state}
        label={label}
        onPressIn={() => {
          if (state === 'idle') setState('holding');
        }}
        onRelease={({ kind }) => {
          // A tap from rest goes on hands-free; a hold saves; a tap while hands-free stops.
          setState(state === 'holding' && kind === 'tap' ? 'recording' : 'idle');
        }}
        onToggle={() => {
          setState(state === 'idle' ? 'recording' : 'idle');
        }}
      />
    </Column>
  );
}
