// SPDX-License-Identifier: AGPL-3.0-only
import { useLocalSearchParams } from 'expo-router';
import { PersonPage } from '../../../../../src/people/person-page';

/** The person page (F4.4 Behavior 5): who the person is and everything open with them, across all businesses. */
export default function Person() {
  const { personId } = useLocalSearchParams<{ personId: string }>();
  return <PersonPage personId={personId} />;
}
