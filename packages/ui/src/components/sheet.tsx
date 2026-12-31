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
  /**
   * In the middle of the window and at most 560 wide, instead of from the bottom edge: for a sheet that people write in
   * on a tablet or a computer (D-100), where a sheet as wide as the window would make long lines.
   */
  isCentred?: boolean;
}

/** A small page over the current one, from the bottom edge. */
export function Sheet({
  isOpen,
  onClose,
  title,
  closeLabel,
  children,
  footer,
  isCentred = false,
}: SheetProps) {
  return (
    <Overlay
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      place={isCentred ? 'middle' : 'bottom'}
      panelStyle={isCentred ? styles.centred : styles.panel}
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
  centred: { maxWidth: 560, width: '90%', maxHeight: '90%', borderRadius: RADII.lg },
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
