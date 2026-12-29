// SPDX-License-Identifier: AGPL-3.0-only
import { MeHub } from '../../../src/shell/me-hub';
import { DestinationScreen } from '../../../src/shell/screen';

export default function Me() {
  return (
    <DestinationScreen id="me">
      <MeHub />
    </DestinationScreen>
  );
}
