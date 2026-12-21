// SPDX-License-Identifier: AGPL-3.0-only
import { SPACING } from '../src/index.js';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

export const Column = ({ children }: { children: ReactNode }) => (
  <View style={styles.column}>{children}</View>
);
export const Row = ({ children }: { children: ReactNode }) => (
  <View style={styles.row}>{children}</View>
);

const styles = StyleSheet.create({
  column: { gap: SPACING.lg, padding: SPACING.lg },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md, alignItems: 'center' },
});
