// SPDX-License-Identifier: AGPL-3.0-only
import { DestinationScreen } from '../src/shell/screen';

/** Above the tabs, from the header of each one. Keyword search (F3.5) replaces the empty state; `?q=` is read there. */
export default function Search() {
  return <DestinationScreen id="search" isBelowTab />;
}
