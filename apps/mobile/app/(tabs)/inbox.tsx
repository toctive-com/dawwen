// SPDX-License-Identifier: AGPL-3.0-only
import { DestinationScreen } from '../../src/shell/screen';

/** The unified Inbox with its segments is T4.7-03; `?segment=` is read there. */
export default function Inbox() {
  return <DestinationScreen id="inbox" />;
}
