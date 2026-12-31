// SPDX-License-Identifier: AGPL-3.0-only
// The parts every destination screen shares: the bar of a screen one level below a tab, and the empty state that the
// route registry requires (E4 F4.7 Behavior 2). Owners replace a screen's content; the frame and the empty state stay.
import { type EmptyStateAction, destinationOf } from '@dawwen/core';
import { EmptyState, IconButton, Pane, SPACING, Text } from '@dawwen/ui';
import { type Href, router } from 'expo-router';
import { type ComponentRef, type ReactNode, useEffect, useRef } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { openQuickCapture } from '../capture/quick-capture-store';
import { useI18n } from '../i18n';
import { iconOf, keyOf } from './destinations';

/**
 * Actions of the app that an empty state may start, by the `command` of its registry row. A command whose feature has
 * not shipped has no entry, and its button is not shown: an empty state never offers what does not work yet.
 */
export const EMPTY_STATE_COMMANDS: Readonly<Record<string, () => void>> = {
  // The quick-capture sheet (F1.3), over the screen that offered it.
  'capture.text': openQuickCapture,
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
  actions,
  children,
}: {
  id: string;
  isBelowTab?: boolean;
  /** Instead of the registered title, such as the name of the person a page shows. */
  title?: string | undefined;
  /** Where Back goes when it is not one step back, such as from a project to its workspace. */
  onBack?: (() => void) | undefined;
  /** Buttons at the inline end of the bar, such as the "+" of Inbox and Today. */
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const destination = destinationOf(id);
  const title = shownTitle ?? t(keyOf(destination?.title_key ?? 'app.name'));
  return (
    <View style={styles.screen} testID={`screen-${id}`}>
      <ScreenBar
        title={title}
        {...(isBelowTab && { onBack: onBack ?? backAlongPath })}
        actions={actions}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pane>{children ?? <DestinationEmptyState id={id} />}</Pane>
      </ScrollView>
    </View>
  );
}

/** Back returns along the path taken, or to Today when the screen was the first one opened. */
export function backAlongPath(): void {
  if (router.canGoBack()) router.back();
  else router.navigate('/today');
}

/** The title of a screen, with Back before it when `onBack` is given. */
export function ScreenBar({
  title,
  onBack,
  focusKey,
  actions,
}: {
  title: string;
  onBack?: () => void;
  /** Buttons at the inline end, such as the "+" of Inbox and Today. */
  actions?: ReactNode;
  /**
   * When it changes after the first paint, the title takes the keyboard focus (web): for a screen that hides the part
   * that had it, such as the list of Settings when a section covers it on a phone.
   */
  focusKey?: string;
}) {
  const { t } = useI18n();
  const titleRef = useRef<ComponentRef<typeof View>>(null);
  const shown = useRef(focusKey);
  useEffect(() => {
    if (shown.current === focusKey) return;
    shown.current = focusKey;
    if (Platform.OS === 'web')
      (titleRef.current as unknown as { focus?: () => void } | null)?.focus?.();
  }, [focusKey]);
  return (
    <View style={styles.bar}>
      {onBack && (
        <IconButton icon="chevron-left" label={t('shell.back')} onPress={onBack} testID="back" />
      )}
      <View
        ref={titleRef}
        style={styles.title}
        {...(Platform.OS === 'web' && { tabIndex: -1 as const })}
        testID="screen-title"
      >
        <Text variant="title" isHeading>
          {title}
        </Text>
      </View>
      {actions}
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
  title: { flex: 1 },
  content: { flexGrow: 1, padding: SPACING.lg, gap: SPACING.xl },
});
