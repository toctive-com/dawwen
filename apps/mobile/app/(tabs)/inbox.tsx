// SPDX-License-Identifier: AGPL-3.0-only
import { QuickCaptureButton } from '../../src/capture/quick-capture';
import { DestinationScreen } from '../../src/shell/screen';

/** The unified Inbox with its segments is T4.7-03; `?segment=` is read there. The "+" writes a note (F1.3). */
export default function Inbox() {
  return <DestinationScreen id="inbox" actions={<QuickCaptureButton />} />;
}
