// SPDX-License-Identifier: AGPL-3.0-only
// Short messages (docs/plan F0.2, "Toast rules"): one at a time, the newest wins, and it waits while somebody uses it.
import {
  createContext,
  type ReactNode,
  use,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { announce, useScreenReader } from '../accessibility.js';
import { Icon, type IconName } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { ELEVATION, RADII, SPACING } from '../tokens.js';
import { Button, IconButton } from './button.js';
import { Text } from './text.js';

export const TOAST_MILLISECONDS = 8_000;

export interface ToastMessage {
  message: string;
  /** The label says what happens. "Undo" is only for things that destroy nothing. */
  actions?: readonly { label: string; onPress: () => void }[];
  tone?: 'neutral' | 'danger' | 'success';
}

export interface Toasts {
  show: (toast: ToastMessage) => void;
  hide: () => void;
}

const ToastContext = createContext<
  (Toasts & { setInset: (id: string, height: number) => void }) | undefined
>(undefined);

function useToastContext() {
  const toasts = useContext(ToastContext);
  if (!toasts) throw new Error('useToast needs a ToastProvider above it');
  return toasts;
}

export function useToast(): Toasts {
  return useToastContext();
}

/** Keeps the space at the bottom free, for example for the tabs and the record button. With several, the highest counts. */
export function useToastInset(height: number): void {
  const { setInset } = useToastContext();
  const id = useId();
  useEffect(() => {
    setInset(id, height);
    return () => {
      setInset(id, 0);
    };
  }, [height, id, setInset]);
}

export function ToastProvider({
  closeLabel,
  route,
  children,
}: {
  /** What screen readers say for ✕. */
  closeLabel: string;
  /** The current page. With a screen reader no message goes away by itself, but it does with a change of the page. */
  route?: string;
  children: ReactNode;
}) {
  const [toast, setToast] = useState<ToastMessage & { id: number }>();
  const [insetsById, setInsetsById] = useState<Record<string, number>>({});
  const inset = Math.max(0, ...Object.values(insetsById));
  // Here and not in the card: the mouse does not move when a newer message comes.
  const [isHovered, setHovered] = useState(false);
  const lastId = useRef(0);
  const hasScreenReader = useScreenReader();
  const insets = use(SafeAreaInsetsContext);
  const isWide = useWindowDimensions().width >= 600;
  const toasts = useMemo(
    () => ({
      show: (next: ToastMessage) => {
        lastId.current += 1;
        setToast({ ...next, id: lastId.current });
      },
      hide: () => {
        setToast(undefined);
        setHovered(false);
      },
      setInset: (id: string, height: number) => {
        setInsetsById((all) => ({ ...all, [id]: height }));
      },
    }),
    [],
  );
  const hasScreenReaderNow = useRef(hasScreenReader);
  useEffect(() => {
    hasScreenReaderNow.current = hasScreenReader;
  }, [hasScreenReader]);
  useEffect(() => {
    if (hasScreenReaderNow.current) toasts.hide();
  }, [route, toasts]);
  return (
    <ToastContext value={toasts}>
      {children}
      {/* It is there before the message: browsers only read changes of a region that they know. Phones use `announce`. */}
      <View
        {...(Platform.OS === 'web' && { 'aria-live': 'polite' as const })}
        // Not `onMouseEnter`: after a tap, browsers on phones send that too, and the end of it only with the next tap.
        onPointerEnter={({ nativeEvent }) => {
          if (nativeEvent.pointerType === 'mouse') setHovered(true);
        }}
        onPointerLeave={() => {
          setHovered(false);
        }}
        pointerEvents="box-none"
        style={[
          styles.place,
          { bottom: inset + (insets?.bottom ?? 0) + SPACING.lg },
          isWide && styles.atTheEnd,
        ]}
      >
        {toast && (
          <ToastCard
            key={toast.id}
            {...toast}
            stays={hasScreenReader || isHovered}
            closeLabel={closeLabel}
            onClose={toasts.hide}
          />
        )}
      </View>
    </ToastContext>
  );
}

const ICONS = { neutral: undefined, danger: 'circle-alert', success: 'circle-check' } as const;

function ToastCard({
  message,
  actions = [],
  tone = 'neutral',
  stays,
  closeLabel,
  onClose,
}: ToastMessage & { stays: boolean; closeLabel: string; onClose: () => void }) {
  const { colors } = useTheme();
  const [isFocused, setFocused] = useState(false);
  const [isTouched, setTouched] = useState(false);
  const isWaiting = stays || isFocused || isTouched;
  const icon: IconName | undefined = ICONS[tone];

  useEffect(() => {
    announce(message);
  }, [message]);
  useEffect(() => {
    if (isWaiting) return undefined;
    const timer = setTimeout(onClose, TOAST_MILLISECONDS);
    return () => {
      clearTimeout(timer);
    };
  }, [isWaiting, onClose]);

  return (
    <View
      testID="toast"
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onTouchStart={() => setTouched(true)}
      onTouchEnd={() => setTouched(false)}
      onTouchCancel={() => setTouched(false)}
      {...(Platform.OS === 'web' && {
        onKeyDown: (event: { nativeEvent: { key: string } }) => {
          if (event.nativeEvent.key === 'Escape') onClose();
        },
      })}
      style={[styles.card, { backgroundColor: colors.raised, borderColor: colors.border }]}
    >
      <View style={styles.row}>
        {icon && <Icon name={icon} color={tone === 'danger' ? colors.danger : colors.success} />}
        <Text style={styles.message}>{message}</Text>
        <IconButton icon="x" label={closeLabel} onPress={onClose} />
      </View>
      {actions.length > 0 && (
        <View style={styles.actions}>
          {actions.map(({ label, onPress }) => (
            <Button
              key={label}
              label={label}
              kind="quiet"
              onPress={() => {
                onClose();
                onPress();
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', start: SPACING.lg, end: SPACING.lg, alignItems: 'center' },
  atTheEnd: { alignItems: 'flex-end' },
  card: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    borderRadius: RADII.md,
    boxShadow: ELEVATION.high,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingStart: SPACING.lg,
    paddingEnd: SPACING.xs,
  },
  message: { flex: 1, paddingVertical: SPACING.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: SPACING.xs },
});
