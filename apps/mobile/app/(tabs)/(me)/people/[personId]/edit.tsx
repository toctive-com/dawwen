// SPDX-License-Identifier: AGPL-3.0-only
import { useLocalSearchParams } from 'expo-router';
import { PersonEditor } from '../../../../../src/people/person-editor';

/** The fields, businesses and roles of a person, and the soft delete (F4.4 Behaviors 1 and 8). */
export default function EditPerson() {
  const { personId } = useLocalSearchParams<{ personId: string }>();
  return <PersonEditor personId={personId} />;
}
