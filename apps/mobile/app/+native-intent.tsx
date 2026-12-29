// SPDX-License-Identifier: AGPL-3.0-only
// On a phone every link that opens the app comes here first, at a cold start and while it runs (E4 F4.7 Behavior 2).
// In a browser the address is the page itself: src/shell/canonical-link checks it there.
import { canonicalPathOf, LINK_NOT_FOUND } from '../src/shell/links';

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return canonicalPathOf(path);
  } catch {
    return LINK_NOT_FOUND;
  }
}
