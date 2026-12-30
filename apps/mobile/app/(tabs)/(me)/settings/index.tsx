// SPDX-License-Identifier: AGPL-3.0-only
import { EmptyState } from '@dawwen/ui';
import { useI18n } from '../../../../src/i18n';

/** Beside the list on a wide window while no section is chosen. A phone shows only the list. */
export default function NothingChosen() {
  const { t } = useI18n();
  return <EmptyState icon="settings" title={t('settings.nothing_chosen')} />;
}
