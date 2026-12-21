// SPDX-License-Identifier: AGPL-3.0-only
import { EmptyState } from '@dawwen/ui';

const TITLE = 'اختار ملاحظة';

/** Beside the list while nothing is chosen. A narrow window shows only the list. */
export default function NothingChosen() {
  return <EmptyState icon="inbox" title={TITLE} />;
}
