// SPDX-License-Identifier: AGPL-3.0-only
import { AboveTabsFrame } from '../src/shell/frame';
import { DestinationScreen } from '../src/shell/screen';

/**
 * Above the tabs on a phone, from the header of each one; in the frame, beside the sidebar, on a wide window. Keyword
 * search (F3.5) replaces the empty state; `?q=` is read there.
 */
export default function Search() {
  return (
    <AboveTabsFrame>
      <DestinationScreen id="search" isBelowTab />
    </AboveTabsFrame>
  );
}
