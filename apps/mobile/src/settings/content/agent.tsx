// SPDX-License-Identifier: AGPL-3.0-only
// Assistant (E0 F0.9 «المساعد»): how the agent speaks its replies (E3 F3.3, T3.3-06): when (`auto` by default: voice
// turns, car mode and the morning brief), with which voice, and how fast. The three are `ai_prefs` fields of the account,
// written with `settings.update`, so they reach every device. The form of address of this section is T0.9-15.
import {
  CommandError,
  type GroupPatch,
  nearestReplySpeed,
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
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../../i18n';
import { useReaderFormat } from '../../notifications/unread';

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
  const speeds = REPLY_SPEEDS.map((speed) => ({
    value: String(speed),
    label: t('settings.tts_speed_value', { speed: format.number(speed) }),
  }));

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
        <SegmentedControl
          label={t('settings.tts_speed')}
          options={speeds}
          value={String(nearestReplySpeed(prefs.tts_speed))}
          onChange={(value) => {
            const speed = REPLY_SPEEDS.find((step) => String(step) === value);
            if (speed !== undefined) save({ tts_speed: speed });
          }}
          testID="reply-voice-speed"
        />
      </Choice>
    </>
  );
}

export function AgentSection() {
  return (
    <View style={styles.section}>
      <ReplyVoice />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', alignItems: 'flex-start', gap: SPACING.xl },
  choice: { alignSelf: 'stretch', alignItems: 'flex-start', gap: SPACING.xs },
});
