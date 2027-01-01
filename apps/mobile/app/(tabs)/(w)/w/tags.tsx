// SPDX-License-Identifier: AGPL-3.0-only
import { DestinationScreen } from '../../../../src/shell/screen';
import { TagManager } from '../../../../src/tags/tag-manager';

/** The tag manager (F4.2 Behavior 5, T4.2-09): rename, merge with its preview, delete. */
export default function Tags() {
  return (
    <DestinationScreen id="tags" isBelowTab>
      <TagManager />
    </DestinationScreen>
  );
}
