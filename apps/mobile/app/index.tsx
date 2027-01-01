// SPDX-License-Identifier: AGPL-3.0-only
import { useToToday } from '../src/shell/to-today';

/** A cold start without a link opens Today (E4 F4.7 Behavior 5); sign-in comes first through the guard of _layout. */
export default function Start() {
  useToToday();
  return null;
}
