// SPDX-License-Identifier: AGPL-3.0-only
// Every command a device may upload, with the arguments the security fuzz builds its attacks from (T0.5-09, 06-quality
// §2.1). A new `clientCallable` command fails `security/command-fuzz.integration.test.ts` until it has an entry here.
// How to write one: docs/sync.md, "Add a command that runs offline".
import type { Json } from '@dawwen/core';
import type { World } from './fuzz.js';

export interface CommandFixture {
  /** Arguments that the attacker's own device may send, which the server applies. */
  valid: (world: World) => Json;
  /**
   * The same command naming the victim's rows wherever it takes an id. Without ids in its arguments, `noIds` says why
   * the command cannot name a row of anybody, such as one that changes only the session's own row.
   */
  attack?: (world: World) => Json;
  noIds?: string;
}

export const COMMAND_FIXTURES: Readonly<Record<string, CommandFixture>> = {
  'settings.update': {
    valid: () => ({ group: 'general', patch: { numerals: 'arab' } }),
    noIds:
      "Changes the settings row of the session's user, which it finds from the session, not from the arguments.",
  },
};
