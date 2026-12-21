// SPDX-License-Identifier: AGPL-3.0-only
// One app for phones, tablets, browsers and the desktop: the width of the window decides (D-100, 02-architecture §1).
import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useTheme } from './theme.js';

/** The smallest width of each class. */
export const WINDOW_WIDTHS = { compact: 0, medium: 600, expanded: 1024 } as const;

export type WindowClass = keyof typeof WINDOW_WIDTHS;

export function windowClassOf(width: number): WindowClass {
  if (width >= WINDOW_WIDTHS.expanded) return 'expanded';
  return width >= WINDOW_WIDTHS.medium ? 'medium' : 'compact';
}

/**
 * Follows the window and not the device: an iPad in Split View can be `compact`. It changes while the app runs, so let
 * the same components move to another place. A component that goes away loses what the user typed.
 */
export const useWindowClass = (): WindowClass => windowClassOf(useWindowDimensions().width);

/** Where the destinations of the app are. */
export const useNavigationPlace = () =>
  (({ compact: 'bottom', medium: 'rail', expanded: 'sidebar' }) as const)[useWindowClass()];

const LIST_WIDTH = { medium: 300, expanded: 360 };

/**
 * A list and the thing that is chosen in it. Side by side in a wide window, with the list at the start, so on the right
 * in Arabic. In a narrow window only one of them shows, and the other one stays there, so its state stays too.
 *
 * For the `_layout` of a section: `detail` is its navigator, with a route for the chosen thing. Then Back, a link and
 * turning the device work. A parameter of one route is not enough: the router adds no step back for it.
 */
export function ListDetail({
  list,
  detail,
  isChosen,
}: {
  list: ReactNode;
  detail: ReactNode;
  /** Whether the route of a chosen thing is open. */
  isChosen: boolean;
}) {
  const { colors } = useTheme();
  const windowClass = useWindowClass();
  const isNarrow = windowClass === 'compact';
  return (
    <View style={styles.row}>
      <View
        testID="list"
        style={[
          isNarrow
            ? styles.fill
            : [styles.list, { width: LIST_WIDTH[windowClass], borderColor: colors.border }],
          isNarrow && isChosen && styles.hidden,
        ]}
      >
        {list}
      </View>
      <View testID="detail" style={[styles.fill, isNarrow && !isChosen && styles.hidden]}>
        {detail}
      </View>
    </View>
  );
}

/** Keeps lines short enough to read in a wide window. */
export const Pane = ({ children }: { children: ReactNode }) => (
  <View style={styles.pane}>{children}</View>
);

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row' },
  fill: { flex: 1 },
  list: { borderEndWidth: 1 },
  hidden: { display: 'none' },
  pane: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' },
});
