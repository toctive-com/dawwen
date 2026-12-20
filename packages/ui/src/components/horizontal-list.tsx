// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useDirection } from '../direction.js';
import { SPACING } from '../tokens.js';

/** For a few things side by side, such as chips. It begins at the start of the language. */
export function HorizontalList({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <ScrollView
      // After a change of the direction it would stay at the wrong end (docs/spikes/RTL.md).
      key={useDirection()}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
      testID={testID}
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { gap: SPACING.sm, paddingHorizontal: SPACING.lg, alignItems: 'center' },
});
