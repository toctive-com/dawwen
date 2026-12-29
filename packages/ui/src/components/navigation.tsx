// SPDX-License-Identifier: AGPL-3.0-only
// The frame of the app (E4 F4.7 Behavior 1): the tab bar of a phone and the sidebar of a wide window. Both only show
// what they are given; the app makes their entries from its route registry, so they keep one order on every device.
import { type ReactNode, use } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { FOCUS_INSIDE } from '../focus.js';
import { Icon, type IconName } from '../icons/icon.js';
import { useAccent, useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { Text } from './text.js';

/** 48 dp, also on iOS: the tabs are what a thumb reaches for most (F4.7 Behavior 9). */
const TARGET = 48;

export interface NavigationEntry {
  key: string;
  label: string;
  icon: IconName;
  isSelected: boolean;
  onPress: () => void;
}

export interface NavigationBarProps {
  /** What screen readers call the bar. */
  label: string;
  entries: readonly NavigationEntry[];
  testID?: string;
}

/**
 * The tabs at the bottom of a phone, in reading order: the first one is on the right in Arabic. Each has its icon and its
 * name; the chosen one says so to screen readers.
 */
export function NavigationBar({ label, entries, testID }: NavigationBarProps) {
  const { colors } = useTheme();
  const { accent } = useAccent();
  // Without a provider, as in a gallery, there is no edge to keep clear of.
  const bottom = use(SafeAreaInsetsContext)?.bottom ?? 0;
  return (
    <View
      role="tablist"
      aria-label={label}
      testID={testID}
      style={[
        styles.bar,
        { backgroundColor: colors.surface, borderColor: colors.border, paddingBottom: bottom },
      ]}
    >
      {entries.map((entry) => {
        const color = entry.isSelected ? accent : colors.muted;
        return (
          <Pressable
            key={entry.key}
            role="tab"
            aria-label={entry.label}
            aria-selected={entry.isSelected}
            testID={`tab-${entry.key}`}
            onPress={entry.onPress}
            style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
          >
            <Icon name={entry.icon} color={color} />
            <Text variant="caption" style={{ color }} numberOfLines={1}>
              {entry.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface SidebarSection {
  key: string;
  /** No title for the first part, whose rows are the tabs of a phone. */
  title?: string;
  entries: readonly NavigationEntry[];
}

export interface SidebarProps {
  label: string;
  /** Above the parts, such as the record button (T4.7-02). */
  header?: ReactNode;
  sections: readonly SidebarSection[];
  /** Pinned to the bottom, such as Settings. */
  footer?: readonly NavigationEntry[];
  testID?: string;
}

const SIDEBAR_WIDTH = 264;

/** The start edge of a wide window: on the right in Arabic. The rows are in the order of the route map. */
export function Sidebar({ label, header, sections, footer = [], testID }: SidebarProps) {
  const { colors } = useTheme();
  const insets = use(SafeAreaInsetsContext);
  const top = insets?.top ?? 0;
  const bottom = insets?.bottom ?? 0;
  return (
    <View
      role="navigation"
      aria-label={label}
      testID={testID}
      style={[
        styles.sidebar,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          paddingTop: top + SPACING.md,
          paddingBottom: bottom + SPACING.md,
        },
      ]}
    >
      {header}
      <ScrollView contentContainerStyle={styles.sections}>
        {sections.map((section) => (
          <View key={section.key} style={styles.section}>
            {section.title !== undefined && (
              <Text variant="caption" color="muted" isHeading style={styles.sectionTitle}>
                {section.title}
              </Text>
            )}
            {section.entries.map((entry) => (
              <SidebarRow key={entry.key} entry={entry} />
            ))}
          </View>
        ))}
      </ScrollView>
      {footer.map((entry) => (
        <SidebarRow key={entry.key} entry={entry} />
      ))}
    </View>
  );
}

function SidebarRow({ entry }: { entry: NavigationEntry }) {
  const { colors } = useTheme();
  const { accent } = useAccent();
  return (
    <Pressable
      role="link"
      aria-label={entry.label}
      aria-current={entry.isSelected ? 'page' : undefined}
      testID={`sidebar-${entry.key}`}
      onPress={entry.onPress}
      style={({ pressed }) => [
        styles.row,
        entry.isSelected && { backgroundColor: colors.background },
        pressed && styles.pressed,
      ]}
    >
      <Icon name={entry.icon} color={entry.isSelected ? accent : colors.muted} />
      <Text variant="label" style={entry.isSelected ? { color: accent } : undefined}>
        {entry.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1 },
  tab: {
    ...FOCUS_INSIDE,
    flex: 1,
    minHeight: TARGET + SPACING.md,
    minWidth: TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingVertical: SPACING.sm,
  },
  sidebar: {
    width: SIDEBAR_WIDTH,
    borderEndWidth: 1,
    paddingHorizontal: SPACING.sm,
    gap: SPACING.sm,
  },
  sections: { gap: SPACING.lg },
  section: { gap: SPACING.xs },
  sectionTitle: { paddingHorizontal: SPACING.md },
  row: {
    ...FOCUS_INSIDE,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: TARGET,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.md,
  },
  pressed: { opacity: 0.6 },
});
