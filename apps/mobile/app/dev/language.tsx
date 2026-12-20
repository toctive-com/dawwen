// SPDX-License-Identifier: AGPL-3.0-only
// To change the language by hand until the settings are there (T0.9-01).
import { Chip, SegmentedControl, Text, TextField } from '@dawwen/ui';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useHoldLanguage, useI18n, useLanguageSetting } from '../../src/i18n';

const LABELS = { language: 'Language', hold: 'Recording', draft: 'Draft' };
const LANGUAGES = [
  { value: 'ar', label: 'العربية' },
  { value: 'en', label: 'English' },
] as const;

export default function LanguageScreen() {
  if (!__DEV__) return <Redirect href="/" />;
  return <Language />;
}

function Language() {
  const { t } = useI18n();
  const { locale, chosen, setLocale } = useLanguageSetting();
  const [isRecording, setRecording] = useState(false);
  const [draft, setDraft] = useState('');
  useHoldLanguage(isRecording);
  return (
    <View style={styles.page}>
      <Text variant="title" isHeading>
        {t('app.name')}
      </Text>
      <SegmentedControl
        label={LABELS.language}
        options={LANGUAGES}
        value={chosen}
        onChange={setLocale}
      />
      {chosen !== locale && <Text>{t('app.language_later')}</Text>}
      <Chip
        label={LABELS.hold}
        isSelected={isRecording}
        onPress={() => {
          setRecording(!isRecording);
        }}
      />
      <TextField label={LABELS.draft} value={draft} onChangeText={setDraft} />
    </View>
  );
}

const styles = StyleSheet.create({ page: { padding: 24, gap: 16 } });
