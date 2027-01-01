// SPDX-License-Identifier: AGPL-3.0-only
// The energy profile of the day (F5.5 Behavior 1, T0.9-04): one level per hour, high / medium / low / off, which the
// planner uses to put demanding work in the high hours. The user starts from a preset («عادي», «صباحي», «بالليل») or
// paints hours: choose a level, then tap the hours it fits. Each hour says its level in words, not only in colour
// (F5.5 AC5), and the hours run in the reading direction. Like the work-week control it keeps a draft and saves it in
// one `settings.update`, so a few taps are one command.
import {
  ENERGY_PRESET_NAMES,
  ENERGY_PRESETS,
  type EnergyLevel,
  type EnergyPreset,
  type EnergyProfile,
  energyPresetOf,
  energySpans,
} from '@dawwen/core';
import type { WallTime } from '@dawwen/i18n';
import {
  Badge,
  Button,
  Chip,
  LevelGrid,
  type LevelStrength,
  SegmentedControl,
  SPACING,
  Text,
  useToast,
} from '@dawwen/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { useReaderFormat } from '../notifications/unread';

export interface EnergyEditorProps {
  value: EnergyProfile;
  /** Resolves true once written; false leaves the draft as it is (the caller said why). */
  onSave: (profile: EnergyLevel[]) => Promise<boolean>;
  testID: string;
}

const LEVEL_KEYS = {
  high: 'energy.level_high',
  medium: 'energy.level_medium',
  low: 'energy.level_low',
  off: 'energy.level_off',
} as const satisfies Record<EnergyLevel, string>;

const STRENGTHS = {
  high: 'strong',
  medium: 'medium',
  low: 'light',
  off: 'none',
} as const satisfies Record<EnergyLevel, LevelStrength>;

const PRESET_KEYS = {
  usual: 'energy.preset_usual',
  morning: 'energy.preset_morning',
  night: 'energy.preset_night',
} as const satisfies Record<EnergyPreset, string>;

/** `HH:00` of an hour of the day; 24, the end of the last hour, is midnight. */
const wallHour = (hour: number) => `${String(hour % 24).padStart(2, '0')}:00` as WallTime;

const sameProfile = (a: EnergyProfile, b: EnergyProfile) =>
  a.every((level, hour) => b[hour] === level);

export function EnergyEditor({ value, onSave, testID }: EnergyEditorProps) {
  const { t } = useI18n();
  const { format } = useReaderFormat();
  const toast = useToast();
  const [draft, setDraft] = useState<EnergyLevel[]>();
  const [brush, setBrush] = useState<EnergyLevel>('high');
  const [isBusy, setBusy] = useState(false);
  const profile = draft ?? value;
  const preset = energyPresetOf(profile);
  const spans = energySpans(profile);
  const isChanged = draft !== undefined && !sameProfile(draft, value);
  const level = (of: EnergyLevel) => t(LEVEL_KEYS[of]);
  const hourText = (hour: number) => format.wallTime(wallHour(hour));

  const paint = (hour: number) => {
    if (profile[hour] === brush) return;
    setDraft(profile.map((old, index) => (index === hour ? brush : old)));
  };
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    const isSaved = await onSave(draft);
    setBusy(false);
    if (!isSaved) return;
    setDraft(undefined);
    toast.show({ message: t('energy.saved'), tone: 'success' });
  };

  return (
    <View style={styles.editor} testID={testID}>
      <View style={styles.group}>
        <Text variant="label">{t('energy.presets_label')}</Text>
        <View style={styles.chips}>
          {ENERGY_PRESET_NAMES.map((name) => (
            <Chip
              key={name}
              label={t(PRESET_KEYS[name])}
              isSelected={preset === name}
              onPress={() => setDraft([...ENERGY_PRESETS[name]])}
              testID={`${testID}-preset-${name}`}
            />
          ))}
          {!preset && <Badge tone="accent" label={t('energy.custom')} />}
        </View>
      </View>
      <View style={styles.group}>
        <Text variant="label">{t('energy.brush_label')}</Text>
        <Text color="muted">{t('energy.brush_hint')}</Text>
        <SegmentedControl
          label={t('energy.brush_label')}
          options={(['high', 'medium', 'low', 'off'] as const).map((of) => ({
            value: of,
            label: level(of),
          }))}
          value={brush}
          onChange={setBrush}
          testID={`${testID}-brush`}
        />
      </View>
      <LevelGrid
        label={t('energy.hours_label')}
        cells={profile.map((of, hour) => ({
          key: String(hour),
          title: hourText(hour),
          level: level(of),
          strength: STRENGTHS[of],
          readerLabel: t('energy.hour_cell', { hour: hourText(hour), level: level(of) }),
          testID: `${testID}-hour-${String(hour)}`,
        }))}
        onPress={paint}
        testID={`${testID}-hours`}
      />
      <View style={styles.group} testID={`${testID}-summary`}>
        {spans.length === 0 ? (
          <Text color="muted">{t('energy.all_off')}</Text>
        ) : (
          <View role="list">
            {spans.map(({ from, to, level: of }) => (
              <View role="listitem" key={from}>
                <Text color="muted">
                  {t('energy.span', { start: hourText(from), end: hourText(to), level: level(of) })}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
      {isChanged && (
        <View style={styles.buttons}>
          <Button
            label={t('energy.save')}
            isBusy={isBusy}
            onPress={() => void save()}
            testID={`${testID}-save`}
          />
          <Button
            kind="quiet"
            label={t('energy.discard')}
            onPress={() => setDraft(undefined)}
            testID={`${testID}-discard`}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { alignSelf: 'stretch', gap: SPACING.lg },
  group: { gap: SPACING.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
