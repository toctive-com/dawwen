// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { RADII, SPACING } from '../tokens.js';
import { Button, type ButtonProps } from './button.js';
import { Overlay } from './overlay.js';
import { Text } from './text.js';

export interface DialogProps {
  isOpen: boolean;
  /** Back, Esc or a press next to the dialog. It must do the same as the harmless button. */
  onClose: () => void;
  /** The question, for example "Delete the recording?". */
  title: string;
  message?: string;
  /** Verbs, not "Yes" and "No". One of them closes the dialog. */
  actions: readonly [ButtonProps, ...ButtonProps[]];
  children?: ReactNode;
}

/** A question that needs an answer now. For everything else, use a `Sheet`. */
export function Dialog({ isOpen, onClose, title, message, actions, children }: DialogProps) {
  return (
    <Overlay
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      place="middle"
      panelStyle={styles.panel}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text variant="heading" isHeading>
          {title}
        </Text>
        {message !== undefined && <Text>{message}</Text>}
        {children}
        <View style={styles.actions}>
          {actions.map((action) => (
            <Button key={action.label} {...action} />
          ))}
        </View>
      </ScrollView>
    </Overlay>
  );
}

const styles = StyleSheet.create({
  panel: { maxWidth: 420, width: '90%', maxHeight: '90%', borderRadius: RADII.lg },
  content: { padding: SPACING.xl, gap: SPACING.md },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
    paddingTop: SPACING.sm,
  },
});
