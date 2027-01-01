// SPDX-License-Identifier: AGPL-3.0-only
// The container of the item screen (E4 F4.2 Behavior 8). The route is a transparent screen above the tabs, so the list
// it was opened from stays mounted behind it and keeps its scroll position:
// - `sheet` (phone, < 600): a full-height sheet from the bottom with a drag handle; swipe down, ✕ or Back closes it.
// - `overlay` (600–1023): a panel 420 wide at the inline end over a darkened page.
// - `panel` (≥ 1024): the same panel beside the page, which is not darkened. Inside the split pane of F4.5 the content
//   (`ItemDetailContent`) sits in the pane itself; this one serves links and lists without a pane.
import {
  containFocus,
  ELEVATION,
  type FocusPanel,
  IconButton,
  motionDuration,
  RADII,
  rememberFocus,
  SPACING,
  Text,
  useReducedMotion,
  useTheme,
} from '@dawwen/ui';
import {
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '../i18n';
import { type ItemContainer as Kind, PANEL_WIDTH, sheetClosesAfter } from './item-model';

const isWeb = Platform.OS === 'web';
/**
 * `data-item-container` on the web: the keys of the item work inside it, unlike under another window (`item-keys.ts`).
 * React Native has no type for `dataSet`, which react-native-web reads.
 */
const ITEM_CONTAINER: object = isWeb ? { dataSet: { itemContainer: true } } : {};
const EASE_OUT = Easing.bezier(0.2, 0.6, 0.35, 1);

export function ItemContainer({
  kind,
  title,
  onClose,
  children,
}: {
  kind: Kind;
  /** What screen readers say for the container. */
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const isReduced = useReducedMotion();
  const titleRef = useRef<ComponentRef<typeof View>>(null);
  const [offset] = useState(() => new Animated.Value(kind === 'sheet' ? 48 : 0));
  useEffect(() => {
    Animated.timing(offset, {
      toValue: 0,
      duration: motionDuration('normal', isReduced),
      easing: EASE_OUT,
      useNativeDriver: !isWeb,
    }).start();
  }, [isReduced, offset]);
  useWebFocus(titleRef, kind);
  const handlers = useSheetDrag(offset, onClose);

  const isSheet = kind === 'sheet';
  const bar = (
    <View style={styles.bar} {...(isSheet && handlers)} testID="item-bar">
      {isSheet && (
        // Only for the eye and the finger that drags: ✕ and Back close it for everyone.
        <View aria-hidden style={styles.handleSpace} testID="item-handle">
          <View style={[styles.handle, { backgroundColor: colors.control }]} />
        </View>
      )}
      <View style={styles.barRow}>
        <View
          ref={titleRef}
          style={styles.barTitle}
          {...(isWeb && { tabIndex: -1 as const })}
          testID="item-container-title"
        >
          <Text variant="label" color="muted">
            {title}
          </Text>
        </View>
        <IconButton
          icon="x"
          label={t('items.detail_close')}
          onPress={onClose}
          testID="item-close"
        />
      </View>
    </View>
  );
  const panel = (
    <Animated.View
      role="dialog"
      aria-label={title}
      // Screen readers stay inside the sheet and the overlay; the side panel leaves the page beside it readable.
      aria-modal={kind !== 'panel'}
      {...ITEM_CONTAINER}
      style={[
        styles.panel,
        { backgroundColor: colors.raised, borderColor: colors.border },
        isSheet
          ? [styles.sheet, { marginTop: insets.top + SPACING.sm, paddingBottom: insets.bottom }]
          : [
              styles.side,
              { width: PANEL_WIDTH, paddingTop: insets.top, paddingBottom: insets.bottom },
            ],
        kind === 'overlay' && { boxShadow: ELEVATION.high },
        { transform: [{ translateY: offset }] },
      ]}
      testID={`item-${kind}`}
    >
      {bar}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    </Animated.View>
  );
  return (
    <View style={[styles.space, !isSheet && styles.row]} testID="screen-item">
      {/* Not a button: Back, Esc and ✕ close it for the keyboard and screen readers. */}
      <View
        aria-hidden
        importantForAccessibility="no"
        onStartShouldSetResponder={() => true}
        onResponderRelease={onClose}
        style={[StyleSheet.absoluteFill, kind !== 'panel' && styles.dark]}
        testID="item-backdrop"
      />
      {panel}
    </View>
  );
}

/**
 * The keyboard in a browser (06-quality, F4.2 Behavior 8). The title takes the focus when the screen opens, so Tab goes
 * on to its chips; the sheet and the overlay keep Tab inside them, as a window does, while the side panel leaves the page
 * beside it reachable. When the screen goes, the focus returns to what opened it, such as the row of the list.
 */
function useWebFocus(ref: RefObject<ComponentRef<typeof View> | null>, kind: Kind) {
  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const title = ref.current as unknown as Partial<FocusPanel> | null;
    if (!title?.ownerDocument) return undefined;
    const restore = rememberFocus(title.ownerDocument);
    title.focus?.();
    return restore;
  }, [ref]);
  const isContained = kind !== 'panel';
  useEffect(() => {
    if (Platform.OS !== 'web' || !isContained) return undefined;
    const title = ref.current as unknown as Partial<FocusPanel> | null;
    const panel = title?.closest?.('[role="dialog"]') as FocusPanel | null | undefined;
    return panel ? containFocus(panel) : undefined;
  }, [ref, isContained]);
}

/**
 * The sheet follows a finger down from its bar, and closes past `sheetClosesAfter`; otherwise it springs back. The
 * responder is made once, so it keeps the first `onClose`: the screen passes `backAlongPath`, which never changes.
 */
function useSheetDrag(offset: Animated.Value, onClose: () => void) {
  const [responder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dy, dx }) => dy > 8 && Math.abs(dy) > Math.abs(dx),
      onPanResponderMove: (_, { dy }) => {
        offset.setValue(Math.max(0, dy));
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        if (sheetClosesAfter(dy, vy)) onClose();
        else Animated.spring(offset, { toValue: 0, useNativeDriver: !isWeb }).start();
      },
      onPanResponderTerminate: () => {
        Animated.spring(offset, { toValue: 0, useNativeDriver: !isWeb }).start();
      },
    }),
  );
  return responder.panHandlers;
}

const styles = StyleSheet.create({
  space: { flex: 1, justifyContent: 'flex-end' },
  row: { flexDirection: 'row', justifyContent: 'flex-end' },
  dark: { backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  panel: { overflow: 'hidden' },
  sheet: {
    flex: 1,
    borderTopStartRadius: RADII.lg,
    borderTopEndRadius: RADII.lg,
  },
  side: { alignSelf: 'stretch', maxWidth: '100%', borderStartWidth: 1 },
  bar: { paddingStart: SPACING.lg, paddingEnd: SPACING.xs, paddingTop: SPACING.xs },
  handleSpace: { alignSelf: 'center', paddingVertical: SPACING.xs },
  handle: { width: 40, height: 4, borderRadius: RADII.full },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: 48 },
  barTitle: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: SPACING.lg, paddingTop: SPACING.sm, gap: SPACING.xl },
});
