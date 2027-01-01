// SPDX-License-Identifier: AGPL-3.0-only
// About Dawwen (F0.9 IA): the version of this build, the licence and the source (D-006: a public AGPL repository).
// «بلّغ عن مشكلة» (T0.9-16) opens the ids-only issue draft. The desktop app adds its updates (T0.7-10).
import { Button, ListItem, SPACING } from '@dawwen/ui';
import { StyleSheet, View } from 'react-native';
import { versionOf } from '../../auth/app-version';
import { useI18n } from '../../i18n';
import { DesktopUpdates } from './desktop-updates';
import { openExternal } from '../../open-external';
import { ReportProblemButton } from '../../report/report-problem';

/** SPDX ids and addresses are the same in every language. */
export const LICENCE = 'AGPL-3.0-only';
export const SOURCE_URL = 'https://github.com/toctive-com/dawwen';

export function AboutSection() {
  const { t } = useI18n();
  const version = versionOf().app_version ?? t('settings.about_version_unknown');
  return (
    <View style={styles.section}>
      <View role="list">
        <View role="listitem">
          <ListItem title={t('settings.about_version')} subtitle={version} testID="about-version" />
        </View>
        <View role="listitem">
          <ListItem title={t('settings.about_licence')} subtitle={LICENCE} testID="about-licence" />
        </View>
      </View>
      <Button
        kind="secondary"
        label={t('settings.about_source')}
        onPress={() => openExternal(SOURCE_URL)}
        testID="about-source"
      />
      <ReportProblemButton />
      <DesktopUpdates />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', alignItems: 'flex-start', gap: SPACING.lg },
});
