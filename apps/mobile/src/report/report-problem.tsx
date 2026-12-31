// SPDX-License-Identifier: AGPL-3.0-only
// «بلّغ عن مشكلة» (E0 F0.9, T0.9-16): a sheet that drafts a `dogfood-capture` issue with ids only and opens it in the
// browser. The app sends nothing by itself: the owner reads the form on GitHub and submits it there, or not.
// Entry points: Settings → About now, and capture detail (F1.1 T1.1-13) through `ReportProblemButton` with the capture's
// ids once that screen exists. The private note in Dawwen (the second destination) needs a command that creates an
// item on the device; until it exists the sheet says it is coming (packages/core `dogfoodNoteDraft` already builds it).
import { githubIssueDraftUrl, type ReportIds, reportIdLines, reportIdsOf } from '@dawwen/core';
import { syncIndicator, useSyncStatus } from '@dawwen/sync/client';
import { Button, Sheet, SPACING, Text, TextArea } from '@dawwen/ui';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { deviceOf } from '../auth/device';
import { useI18n } from '../i18n';
import { openExternal } from '../open-external';

/** What a caller knows about the capture the report is about. Only ids: the transcript is never passed in. */
export type CaptureIds = Pick<ReportIds, 'capture_id' | 'pipeline_state' | 'failure_code'>;

/** The version of the system: phones have it; a browser does not say it reliably. */
const osVersionOf = (): string | undefined =>
  Platform.OS === 'ios' || Platform.OS === 'android' ? String(Platform.Version) : undefined;

/** The ids of this device and app, with those of the capture when there is one. */
export function useReportIds(capture: CaptureIds = {}): ReportIds {
  const { locale } = useI18n();
  const sync = useSyncStatus();
  const device = deviceOf(locale);
  return reportIdsOf({
    ...capture,
    app_version: device.app_version,
    platform: device.platform,
    os_version: osVersionOf(),
    form_factor: device.form_factor,
    locale,
    sync_state: syncIndicator(sync),
    sync_pending: sync.pending,
  });
}

export interface ReportProblemSheetProps {
  isOpen: boolean;
  onClose: () => void;
  capture?: CaptureIds;
}

export function ReportProblemSheet({ isOpen, onClose, capture }: ReportProblemSheetProps) {
  const { t } = useI18n();
  const ids = useReportIds(capture);
  const [details, setDetails] = useState('');
  const openDraft = () => {
    openExternal(githubIssueDraftUrl(ids, details));
    setDetails('');
    onClose();
  };
  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={t('report.title')}
      closeLabel={t('app.close')}
      footer={<Button label={t('report.open')} onPress={openDraft} testID="report-open-github" />}
    >
      <Text testID="report-public-notice">{t('report.public_notice')}</Text>
      <View style={styles.ids} testID="report-ids">
        <Text variant="label">{t('report.ids_title')}</Text>
        {/* Ids are Latin text in any language: they keep their own order. */}
        {reportIdLines(ids).map((line) => (
          <Text key={line} color="muted" style={styles.id}>
            {line}
          </Text>
        ))}
      </View>
      <TextArea
        label={t('report.details')}
        hint={t('report.details_hint')}
        value={details}
        onChangeText={setDetails}
        testID="report-details"
      />
      <Text color="muted">{t('report.nothing_sent')}</Text>
      <Text color="muted" testID="report-private-note-later">
        {t('report.private_note_later')}
      </Text>
    </Sheet>
  );
}

/** The action that opens the sheet, for Settings → About and capture detail. */
export function ReportProblemButton({ capture }: { capture?: CaptureIds }) {
  const { t } = useI18n();
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <Button
        kind="secondary"
        label={t('report.title')}
        onPress={() => setOpen(true)}
        testID="report-problem"
      />
      <ReportProblemSheet
        isOpen={isOpen}
        onClose={() => setOpen(false)}
        {...(capture && { capture })}
      />
    </>
  );
}

const styles = StyleSheet.create({
  ids: { gap: SPACING.xs },
  id: { writingDirection: 'ltr' },
});
