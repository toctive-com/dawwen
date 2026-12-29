// SPDX-License-Identifier: AGPL-3.0-only
import { useLocalSearchParams } from 'expo-router';
import { PersonNamesScreen } from '../../../../../src/people/person-names';

/** Every name a person is known by, and the nicknames the owner adds (F4.4 Behavior 2). */
export default function PersonNames() {
  const { personId } = useLocalSearchParams<{ personId: string }>();
  return <PersonNamesScreen personId={personId} />;
}
