// SPDX-License-Identifier: AGPL-3.0-only
import { useLocalSearchParams } from 'expo-router';
import { BriefScreen } from '../../src/brief/brief-screen';

/**
 * The morning brief (F5.2), `dawwen://brief/:date?autoplay=1`: `:date` is a day or `today`, and `autoplay=1` (the
 * brief notification, car mode) starts it without a tap. A route of its own, so the web app loads the player only here.
 */
export default function Brief() {
  const { date, autoplay } = useLocalSearchParams<{ date: string; autoplay?: string }>();
  return <BriefScreen date={date} autoplay={autoplay === '1'} />;
}
