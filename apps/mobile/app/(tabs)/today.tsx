// SPDX-License-Identifier: AGPL-3.0-only
import { QuickCaptureButton } from '../../src/capture/quick-capture';
import { NextPrayerChip } from '../../src/prayer/next-prayer-chip';
import { DestinationScreen } from '../../src/shell/screen';

/**
 * The launch screen; its cards and lists are T4.7-04 on the registry of T4.7-14. The header has the next prayer and its
 * countdown when the prayer display is on (F5.6, T5.6-05); the "+" writes a note (F1.3).
 */
export default function Today() {
  return (
    <DestinationScreen
      id="today"
      actions={
        <>
          <NextPrayerChip />
          <QuickCaptureButton />
        </>
      }
    />
  );
}
