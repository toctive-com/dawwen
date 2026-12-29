// SPDX-License-Identifier: AGPL-3.0-only
import { DestinationScreen } from '../../../../src/shell/screen';

/** The People list (F4.4, T4.4-05) replaces the empty state; `?filter=waiting` is read there. */
export default function People() {
  return <DestinationScreen id="people" isBelowTab />;
}
