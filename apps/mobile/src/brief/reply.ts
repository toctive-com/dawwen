// SPDX-License-Identifier: AGPL-3.0-only
// «رد» after the brief (E5 F5.2 Behavior 6, AC 6). It hands over to the capture entry point, the one way the app takes
// the owner's words; the player pauses first. The voice recorder (F1.1) and the agent conversation seeded with the
// brief and its plan (`agent_conversations.channel='voice'`, T5.2-09 with F3.1) have not landed, so until then this
// opens the quick-capture sheet (F1.3), which every capture surface shares: T5.2-09 replaces this body.
import { openQuickCapture } from '../capture/quick-capture-store';

export function replyToBrief(): void {
  openQuickCapture();
}
