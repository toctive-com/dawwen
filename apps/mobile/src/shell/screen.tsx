// SPDX-License-Identifier: AGPL-3.0-only
// The parts every destination screen shares: the bar of a screen one level below a tab, and the empty state that the
// route registry requires (E4 F4.7 Behavior 2). Owners replace a screen's content; the frame and the empty state stay.
import { type EmptyStateAction, destinationOf } from '@dawwen/core';
import { EmptyState, IconButton, Pane, SPACING, Text } from '@dawwen/ui';
import { type Href, router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { iconOf, keyOf } from './destinations';

/**
 * Actions of the app that an empty state may start, by the `command` of its registry row. A command whose feature has
 * not shipped has no entry, and its button is not shown: an empty state never offers what does not work yet.
 */
export const EMPTY_STATE_COMMANDS: Readonly<Record<string, () => void>> = {
  // The person editor (T4.4-06) opens on its registered route; people are created there, offline too.
  'person.create': () => {
    router.push('/people/new');
  },
};

/**
 * A screen of a destination. One level below a tab it has a title and Back, which returns along the path taken; the
 * chevron points to the right in Arabic (the icon turns with the direction).
 */
export function DestinationScreen({
  id,
  isBelowTab = false,
  title: shownTitle,
  onBack,
  children,
}: {
  id: string;
  isBelowTab?: boolean;
  /** Instead of the registered title, such as the name of the person a page shows. */
  title?: string | undefined;
  /** Where Back goes when it is not one step back, such as from a project to its workspace. */
  onBack?: (() => void) | undefined;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const destination = destinationOf(id);
  const title = shownTitle ?? t(keyOf(destination?.title_key ?? 'app.name'));
  return (
    <View style={styles.screen} testID={`screen-${id}`}>
      <View style={styles.bar}>
        {isBelowTab && (
          <IconButton
            icon="chevron-left"
            label={t('shell.back')}
            onPress={() => {
              if (onBack) onBack();
              else if (router.canGoBack()) router.back();
              else router.navigate('/today');
            }}
            testID="back"
          />
        )}
        <Text variant="title" isHeading style={styles.title}>
          {title}
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pane>{children ?? <DestinationEmptyState id={id} />}</Pane>
      </ScrollView>
    </View>
  );
}

/** The registered empty state of a destination, in the language of the interface. */
export function DestinationEmptyState({ id }: { id: string }) {
  const { t } = useI18n();
  const destination = destinationOf(id);
  if (!destination) return null;
  const { emptyState } = destination;
  const action = actionOf(emptyState.primary_action);
  return (
    <View testID={`empty-${id}`}>
      <EmptyState
        icon={iconOf(destination)}
        title={t(keyOf(emptyState.copy_key))}
        {...(action && { action: { label: t(keyOf(action.label_key)), onPress: action.run } })}
      />
    </View>
  );
}

function actionOf(action: EmptyStateAction): { label_key: string; run: () => void } | undefined {
  if (action.route !== undefined) {
    const route = action.route as Href;
    return { label_key: action.label_key, run: () => router.navigate(route) };
  }
  const run = EMPTY_STATE_COMMANDS[action.command];
  return run && { label_key: action.label_key, run };
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: 48,
    paddingHorizontal: SPACING.lg,
  },
  title: { flexShrink: 1 },
  content: { flexGrow: 1, padding: SPACING.lg, gap: SPACING.xl },
});
