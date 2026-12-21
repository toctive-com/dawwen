// SPDX-License-Identifier: AGPL-3.0-only
// The direction of the interface and the one of a text (docs/design-system.md). The app puts the provider at the top.
import { type Direction, directionOfText, isolate } from '@dawwen/i18n';
import { createContext, type ReactNode, useContext } from 'react';
import { Platform } from 'react-native';

const DirectionContext = createContext<Direction | undefined>(undefined);

export function DirectionProvider(props: { direction: Direction; children: ReactNode }) {
  return <DirectionContext value={props.direction}>{props.children}</DirectionContext>;
}

/** The direction of the language of the interface. */
export function useDirection(): Direction {
  const direction = useContext(DirectionContext);
  if (!direction) throw new Error('useDirection needs a DirectionProvider above it');
  return direction;
}

/** For a root: the app, a window above it, or a part with another direction (docs/spikes/RTL.md). */
export const directionProps = (direction: Direction) => ({
  style: { direction },
  // react-native-web places `start` and `end` by this attribute, not by the style.
  ...(Platform.OS === 'web' && { dir: direction }),
});

export type Edge = 'start' | 'end';

/** For `textAlign` and for libraries that only know left and right. Styles have `marginStart`, `end` and so on. */
export function sideOf(edge: Edge, direction: Direction): 'left' | 'right' {
  return (edge === 'start') === (direction === 'ltr') ? 'left' : 'right';
}

/** Multiply a `translateX` or the distance of a swipe with it: more than 0 is then towards the end. */
export const towardsEnd = (direction: Direction): 1 | -1 => (direction === 'ltr' ? 1 : -1);

/**
 * For the text in an input that the user wrote, or its placeholder: it starts at the side where its own language starts.
 * `fallback` is for texts without letters: the language of the item, or else the interface.
 */
export function contentStyle(text: string, fallback: Direction) {
  const writingDirection = directionOfText(text, fallback);
  return { writingDirection, textAlign: sideOf('start', writingDirection) };
}

/**
 * For a `Text` in our own component: where a text in the direction `own` starts, in an interface in the direction
 * `around`. Phones turn left and right around in a `Text` when the layout goes from right to left, but not in an input.
 */
export function textAlignOf(own: Direction, around: Direction): 'left' | 'right' | 'start' | 'end' {
  if (Platform.OS === 'web') return sideOf('start', own);
  return own === around ? 'start' : 'end';
}

/** A name, title, time or number inside a sentence, for example `<Text>… <Bidi>{name}</Bidi> …</Text>`. */
export const Bidi = ({ children }: { children: string }) => isolate(children);
