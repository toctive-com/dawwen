// SPDX-License-Identifier: AGPL-3.0-only
// One section of Settings (F0.9, T0.9-01): its name, what it holds, and its settings. A section whose task has not shipped
// says it is coming; a section owned by another destination (Workspaces, F4.1) links there. The task of a section adds
// its screen to `SECTION_CONTENT` and nothing else changes.
import type { SettingsSection } from '@dawwen/core';
import { Button, Pane, SPACING, Text } from '@dawwen/ui';
import { type Href, router } from 'expo-router';
import type { ComponentType } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { keyOf } from '../shell/destinations';
import { AboutSection } from './content/about';
import { AccessibilitySection } from './content/accessibility';
import { AccountSection } from './content/account';
import { AgentSection } from './content/agent';
import { AiModelsSection } from './content/ai-models';
import { LanguageSection } from './content/language';
import { PrayerSection } from './content/prayer';
import { TimeSection } from './content/time';
import { WorkdaySection } from './content/workday';

/** The sections that hold settings in this build, by id. */
export const SECTION_CONTENT: Readonly<Record<string, ComponentType>> = {
  account: AccountSection,
  agent: AgentSection,
  'ai-models': AiModelsSection,
  language: LanguageSection,
  accessibility: AccessibilitySection,
  time: TimeSection,
  prayer: PrayerSection,
  workday: WorkdaySection,
  about: AboutSection,
};

/** `hasHeading` is false on a phone, where the bar above already names the section. */
export function SettingsSectionScreen({
  section,
  hasHeading,
}: {
  section: SettingsSection;
  hasHeading: boolean;
}) {
  const { t } = useI18n();
  const Content = SECTION_CONTENT[section.id];
  const title = t(keyOf(section.title_key));
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      testID={`settings-section-${section.id}`}
    >
      <Pane>
        <View style={styles.texts}>
          {hasHeading && (
            <Text variant="heading" isHeading>
              {title}
            </Text>
          )}
          <Text color="muted">{t(keyOf(section.summary_key))}</Text>
        </View>
        <View style={styles.body}>
          {Content ? (
            <Content />
          ) : section.linksTo ? (
            <Button
              kind="secondary"
              label={t('settings.open_linked', { name: title })}
              onPress={() => {
                router.navigate(section.linksTo as Href);
              }}
              testID="settings-open-linked"
            />
          ) : (
            <Text testID="settings-soon">{t('shell.settings_section_soon')}</Text>
          )}
        </View>
      </Pane>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, padding: SPACING.lg },
  texts: { gap: SPACING.xs },
  body: { gap: SPACING.lg, paddingTop: SPACING.xl, alignItems: 'flex-start' },
});
