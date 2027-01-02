// SPDX-License-Identifier: AGPL-3.0-only
import { useLocalSearchParams } from 'expo-router';
import { PersonMerge } from '../../../../../src/people/person-merge';

/** Two people merged into one, with the fields chosen side by side (F4.4 Behavior 6). */
export default function MergePerson() {
  const { personId } = useLocalSearchParams<{ personId: string }>();
  return <PersonMerge personId={personId} />;
}
