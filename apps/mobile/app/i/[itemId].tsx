// SPDX-License-Identifier: AGPL-3.0-only
import { useLocalSearchParams } from 'expo-router';
import { ItemDetailScreen } from '../../src/items/item-detail';

/**
 * The item screen (F4.2 Behavior 8), `dawwen://i/:itemId`: above the tabs, over the list it was opened from. A route of
 * its own, so the web app loads it only when an item opens.
 */
export default function Item() {
  const { itemId } = useLocalSearchParams<{ itemId: string }>();
  return <ItemDetailScreen itemId={itemId} />;
}
