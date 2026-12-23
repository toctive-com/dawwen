// SPDX-License-Identifier: AGPL-3.0-only
// The frame of the sign-in pages: a narrow column in the middle, above the keyboard.
import { Pane, RADII, SPACING, Text, useTheme } from '@dawwen/ui';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function AuthPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SafeAreaView style={styles.fill}>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Pane>
            <View style={styles.column}>
              <Text variant="title" isHeading>
                {title}
              </Text>
              {children}
            </View>
          </Pane>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** A message that must be read before anything else, such as why the session ended. */
export function Notice({ children, testID }: { children: string; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.warning }]}
    >
      <Text>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: SPACING.lg },
  column: { width: '100%', maxWidth: 420, alignSelf: 'center', gap: SPACING.lg },
  notice: { padding: SPACING.md, borderRadius: RADII.md, borderStartWidth: 4 },
});
