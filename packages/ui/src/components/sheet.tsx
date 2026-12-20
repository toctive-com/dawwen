// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { RADII, SPACING } from '../tokens.js';
import { IconButton } from './button.js';
import { Overlay } from './overlay.js';
import { Text } from './text.js';

export interface SheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  /** What screen readers say for ✕. */
  closeLabel: string;
  children: ReactNode;
  /** Stays visible below the content, for example the button that saves. */
  footer?: ReactNode;
}

/** A small page over the current one, from the bottom edge. */
export function Sheet({ isOpen, onClose, title, closeLabel, children, footer }: SheetProps) {
  return (
    <Overlay
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      place="bottom"
      panelStyle={styles.panel}
    >
      <View style={styles.header}>
        <Text variant="heading" isHeading style={styles.title}>
          {title}
        </Text>
        <IconButton icon="x" label={closeLabel} onPress={onClose} />
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      {footer !== undefined && <View style={styles.footer}>{footer}</View>}
    </Overlay>
  );
}

const styles = StyleSheet.create({
  panel: {
    maxWidth: 640,
    maxHeight: '90%',
    borderTopStartRadius: RADII.lg,
    borderTopEndRadius: RADII.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingStart: SPACING.lg,
    paddingEnd: SPACING.xs,
    paddingTop: SPACING.sm,
  },
  title: { flex: 1 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { padding: SPACING.lg, gap: SPACING.lg },
  footer: { padding: SPACING.lg, paddingTop: SPACING.sm },
});
