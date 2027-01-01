// SPDX-License-Identifier: AGPL-3.0-only
// Assistant (E0 F0.9 «المساعد»): how «دوّن» addresses the owner (T0.9-15, in `agent-address`), and how the agent speaks
// its replies (E3 F3.3, T3.3-06): when (`auto` by default: voice turns, car mode and the morning brief), with which
// voice, and how fast. The three are `ai_prefs` fields of the account, written with `settings.update`, so they reach
// every device.
import {
  CommandError,
  type GroupPatch,
  readSettings,
  REPLY_SPEEDS,
  REPLY_VOICE_MODES,
  type ReplyVoiceMode,
  replyVoicesOf,
  updateSettings,
} from '@dawwen/core';
import { errorText } from '@dawwen/i18n';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { SegmentedControl, SPACING, Text, useToast } from '@dawwen/ui';
import { RadioList } from '@dawwen/ui/radio-list';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../../i18n';
import { useReaderFormat } from '../../notifications/unread';
import { AgentAddress } from './agent-address';

export const AI_PREFS_QUERY = 'SELECT ai_prefs FROM user_settings LIMIT 1';

const MODE_KEYS = {
  auto: 'settings.reply_voice_auto',
  always: 'settings.reply_voice_always',
  never: 'settings.reply_voice_never',
} as const satisfies Record<ReplyVoiceMode, string>;

/** The value of the default voice in the picker; a listed voice is `voice:<id>`, so no id can take its place. */
const DEFAULT_VOICE = 'default';
const voiceValue = (id: string) => `voice:${id}`;

/** The local database keeps a group as JSON text. Broken text reads as the defaults, as `readSettings` does. */
function groupOf(stored: unknown): unknown {
  if (typeof stored !== 'string') return stored;
  try {
    return JSON.parse(stored);
  } catch {
    return undefined;
  }
}

/** A choice with its name above it, and what it does under the name. */
function Choice({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={styles.choice}>
      <Text variant="label">{label}</Text>
      {hint !== undefined && (
        <Text variant="caption" color="muted">
          {hint}
        </Text>
      )}
      {children}
    </View>
  );
}

/**
 * The reply voice of the account. Signed out there is no account to keep it in, so nothing is shown. Until the first sync
 * brings the settings row, `settings.update` has nothing to change (`E_NOT_FOUND`), so the choices wait.
 */
function ReplyVoice() {
  const i18n = useI18n();
  const { t } = i18n;
  const toast = useToast();
  const client = useSyncClient();
  const { format } = useReaderFormat();
  const { data } = useQuery<{ ai_prefs: unknown }>(AI_PREFS_QUERY);
  if (!client) return null;
  const row = data[0];
  if (!row) {
    return (
      <Text color="muted" testID="reply-voice-waiting">
        {t('settings.reply_voice_waiting')}
      </Text>
    );
  }
  const prefs = readSettings('ai_prefs', groupOf(row.ai_prefs));
  // Offline it waits in the queue of the sync, like every command (F0.5). A refusal on the device says why.
  const save = (patch: GroupPatch<'ai_prefs'>) => {
    client.write(updateSettings, { group: 'ai_prefs', patch }).catch((failure: unknown) => {
      const code = failure instanceof CommandError ? failure.code : 'E_INTERNAL';
      toast.show({ message: errorText(i18n, code), tone: 'danger' });
    });
  };

  const modes = REPLY_VOICE_MODES.map((mode) => ({ value: mode, label: t(MODE_KEYS[mode]) }));
  const voices = [
    { value: DEFAULT_VOICE, label: t('settings.tts_voice_default') },
    ...replyVoicesOf(prefs.tts_voice).map(({ id, name }) => ({
      value: voiceValue(id),
      label: name,
    })),
  ];
  const speedText = (speed: number) =>
    t('settings.tts_speed_value', { speed: format.number(speed) });
  const speeds = REPLY_SPEEDS.map((speed) => ({
    key: String(speed),
    title: speedText(speed),
    testID: `reply-voice-speed-${String(speed)}`,
  }));
  // A speed written elsewhere between the steps (the group takes 0.5–2) marks no step, so any step is a change.
  const chosenSpeed = REPLY_SPEEDS.find((step) => step === prefs.tts_speed);

  return (
    <>
      <Choice label={t('settings.reply_voice')} hint={t('settings.reply_voice_hint')}>
        <SegmentedControl
          label={t('settings.reply_voice')}
          options={modes}
          value={prefs.agent_reply_voice}
          onChange={(agent_reply_voice) => {
            save({ agent_reply_voice });
          }}
          testID="reply-voice-mode"
        />
      </Choice>
      <Choice label={t('settings.tts_voice')} hint={t('settings.tts_voice_hint')}>
        <SegmentedControl
          label={t('settings.tts_voice')}
          options={voices}
          value={prefs.tts_voice === null ? DEFAULT_VOICE : voiceValue(prefs.tts_voice)}
          onChange={(value) => {
            save({ tts_voice: value === DEFAULT_VOICE ? null : value.slice('voice:'.length) });
          }}
          testID="reply-voice-voice"
        />
      </Choice>
      <Choice label={t('settings.tts_speed')} hint={t('settings.tts_speed_hint')}>
        {chosenSpeed === undefined && (
          <Text color="muted" testID="reply-voice-speed-other">
            {t('settings.tts_speed_other', { speed: speedText(prefs.tts_speed) })}
          </Text>
        )}
        <View style={styles.list} testID="reply-voice-speed">
          <RadioList
            label={t('settings.tts_speed')}
            rows={speeds}
            chosen={chosenSpeed === undefined ? undefined : String(chosenSpeed)}
            onChoose={(key) => {
              const speed = REPLY_SPEEDS.find((step) => String(step) === key);
              if (speed !== undefined && speed !== prefs.tts_speed) save({ tts_speed: speed });
            }}
          />
        </View>
      </Choice>
    </>
  );
}

export function AgentSection() {
  return (
    <View style={styles.section}>
      <AgentAddress />
      <ReplyVoice />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', alignItems: 'flex-start', gap: SPACING.xl },
  choice: { alignSelf: 'stretch', alignItems: 'flex-start', gap: SPACING.xs },
  list: { alignSelf: 'stretch' },
});
