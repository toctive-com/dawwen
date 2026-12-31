// SPDX-License-Identifier: AGPL-3.0-only
// The record button of capture (F1.1, T0.2-09). It only shows the state and reports presses: the screen that holds it
// records, and decides what a slide does (T1.1-04).
import { useEffect, useEffectEvent, useRef } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '../icons/icon.js';
import { useAccent, useTheme } from '../theme.js';
import { RADII } from '../tokens.js';

/**
 * `idle`: ready. `holding`: records while the finger stays (push-to-talk). `recording`: hands-free after a tap.
 * `locked`: hands-free after a slide up while holding.
 */
export type RecordState = 'idle' | 'holding' | 'recording' | 'locked';

/** From this long a press is a hold, which records while held; shorter is a tap (F1.1 Behavior, D-075). */
export const HOLD_MS = 250;

export type PressKind = 'tap' | 'hold';

export const pressKindOf = (heldMs: number): PressKind => (heldMs >= HOLD_MS ? 'hold' : 'tap');

/** The moments that the hand feels. `press` comes first in every press, before the screen records. */
export type CaptureHaptic = 'press' | 'lock';

// The types of a browser are not here, because phones run this package too.
const browser = globalThis as { navigator?: { vibrate?: (ms: number) => boolean } };

/**
 * What a browser can do: a short vibration where it has one (Chrome on Android). The phones pass their own, from the
 * app's haptics module, to `onHaptic`.
 */
export function browserHaptic(kind: CaptureHaptic): void {
  browser.navigator?.vibrate?.(kind === 'press' ? 10 : 20);
}

/** A prop of react-native-web's `Pressable` that the types of React Native do not know. */
const WEB_PRESS_AT_ONCE = Platform.OS === 'web' ? ({ delayPressIn: 0 } as object) : {};

/**
 * A button that stays on while it records. Browsers know `aria-pressed`; React Native does not, and says a toggle
 * button's `checked` state (VoiceOver and TalkBack: "on" and "off").
 */
const toggleSemantics = (isOn: boolean) =>
  Platform.OS === 'web'
    ? ({ role: 'button', 'aria-pressed': isOn } as const)
    : ({ accessibilityRole: 'togglebutton', 'aria-checked': isOn } as const);

/** A press that ended in a screen reader's or keyboard's activation within this time belongs to the same press. */
const SAME_PRESS_MS = 1000;

export interface RecordButtonProps {
  state: RecordState;
  /** What it is, for example "سجّل ملاحظة صوتية". Screen readers say it, then "on" while it records. */
  label: string;
  /** At once when the finger lands, after the press feedback. The screen starts to record here. */
  onPressIn: () => void;
  /** When the finger leaves: a `tap` goes on hands-free or stops it, a `hold` saves. */
  onRelease: (press: { kind: PressKind; heldMs: number }) => void;
  /**
   * A press without a finger: a screen reader's double tap, which starts or stops (toggle semantics, F1.1 AC 6).
   */
  onToggle: () => void;
  /** Defaults to `browserHaptic` in a browser and to nothing on phones. */
  onHaptic?: (kind: CaptureHaptic) => void;
  size?: number;
  isDisabled?: boolean;
  testID?: string;
}

/**
 * Round, in the accent at rest and in the colour of danger while it records. The press shows on the frame after the
 * finger lands (well under the 150 ms of the NFR): no animation stands between them.
 */
export function RecordButton({
  state,
  label,
  onPressIn,
  onRelease,
  onToggle,
  onHaptic = Platform.OS === 'web' ? browserHaptic : undefined,
  size = 64,
  isDisabled = false,
  testID,
}: RecordButtonProps) {
  const { colors } = useTheme();
  const { accent, onAccent } = useAccent();
  const pressedAt = useRef<number | undefined>(undefined);
  const releasedAt = useRef(Number.NEGATIVE_INFINITY);

  const isLocked = state === 'locked';
  const onLocked = useEffectEvent(() => onHaptic?.('lock'));
  useEffect(() => {
    if (isLocked) onLocked();
  }, [isLocked]);

  const isRecording = state !== 'idle';
  const fill = isRecording ? colors.danger : accent;
  const ink = isRecording ? colors.onDanger : onAccent;
  // The state shows also without its colour: a square to stop, a larger button while held, a lock.
  const icon = state === 'recording' || state === 'locked' ? 'square' : 'mic';
  return (
    <Pressable
      {...toggleSemantics(isRecording)}
      aria-label={label}
      aria-disabled={isDisabled}
      disabled={isDisabled}
      testID={testID}
      // react-native-web waits 50 ms before a press starts, by default; phones do not wait.
      {...WEB_PRESS_AT_ONCE}
      onPressIn={() => {
        pressedAt.current = Date.now();
        onHaptic?.('press');
        onPressIn();
      }}
      onPressOut={() => {
        const start = pressedAt.current;
        if (start === undefined) return;
        pressedAt.current = undefined;
        releasedAt.current = Date.now();
        const heldMs = releasedAt.current - start;
        onRelease({ kind: pressKindOf(heldMs), heldMs });
      }}
      onPress={() => {
        // A finger's press was reported by `onPressOut`; this is its click.
        if (pressedAt.current !== undefined || Date.now() - releasedAt.current < SAME_PRESS_MS)
          return;
        onToggle();
      }}
      style={({ pressed }) => [
        styles.button,
        {
          width: size,
          height: size,
          backgroundColor: fill,
        },
        state === 'holding' && styles.grown,
        pressed && styles.pressed,
        isDisabled && styles.faded,
      ]}
    >
      <Icon name={icon} size={size * 0.4} color={ink} />
      {isLocked && (
        <View
          style={[styles.lock, { backgroundColor: colors.surface, borderColor: colors.danger }]}
        >
          <Icon name="lock" size={14} color={colors.danger} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.full,
  },
  grown: { transform: [{ scale: 1.15 }] },
  pressed: { transform: [{ scale: 0.9 }] },
  faded: { opacity: 0.6 },
  lock: {
    position: 'absolute',
    top: -6,
    end: -6,
    padding: 3,
    borderWidth: 1,
    borderRadius: RADII.full,
  },
});
