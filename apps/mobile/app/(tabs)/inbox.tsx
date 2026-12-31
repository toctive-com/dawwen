// SPDX-License-Identifier: AGPL-3.0-only
import { QuickCaptureButton } from '../../src/capture/quick-capture';
import { NotificationInbox } from '../../src/notifications/inbox';
import { DestinationEmptyState, DestinationScreen } from '../../src/shell/screen';

/**
 * The unified Inbox. Its segment switcher, counts and the other segments are T4.7-03 (`?segment=` is read there); until
 * then it shows the notification inbox of F4.3 (T4.3-09), which becomes its Notifications segment. With no notification
 * the whole Inbox is empty, so it shows its registered empty state. The "+" writes a note (F1.3).
 */
export default function Inbox() {
  return (
    <DestinationScreen id="inbox" actions={<QuickCaptureButton />}>
      <NotificationInbox whenEmpty={<DestinationEmptyState id="inbox" />} />
    </DestinationScreen>
  );
}
