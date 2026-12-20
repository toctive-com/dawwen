// SPDX-License-Identifier: AGPL-3.0-only
import { type ReactNode, useId } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { arrowKeys, tabStop } from '../arrow-keys.js';
import { useDirection } from '../direction.js';
import { FOCUS_INSIDE } from '../focus.js';
import { useAccent, useTheme } from '../theme.js';
import { SPACING } from '../tokens.js';
import { Text } from './text.js';

export interface TabsProps<Value extends string> {
  /** What the tabs are about. Nobody sees it, but screen readers say it. */
  label: string;
  tabs: readonly { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
  /** The part of the page that belongs to the chosen tab. It fills the rest of the column that it is in. */
  children: ReactNode;
  testID?: string;
}

/** Parts of one page. The tab bar at the bottom of the app is navigation, not this. */
export function Tabs<Value extends string>({
  label,
  tabs,
  value,
  onChange,
  children,
  testID,
}: TabsProps<Value>) {
  const { colors } = useTheme();
  const { accent } = useAccent();
  const direction = useDirection();
  const id = useId();
  return (
    <>
      <ScrollView
        key={direction} // like HorizontalList
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        testID={testID}
        style={[styles.bar, { borderColor: colors.border }]}
      >
        <View
          role="tablist"
          aria-label={label}
          {...arrowKeys('tab', { direction, selects: true })}
          style={styles.tabs}
        >
          {tabs.map((tab) => {
            const isSelected = tab.value === value;
            return (
              <Pressable
                key={tab.value}
                id={`${id}-${tab.value}`}
                role="tab"
                aria-label={tab.label}
                aria-selected={isSelected}
                {...tabStop(isSelected)}
                onPress={() => {
                  if (!isSelected) onChange(tab.value);
                }}
                style={({ pressed }) => [
                  styles.tab,
                  isSelected && { borderColor: accent },
                  pressed && styles.pressed,
                ]}
              >
                <Text variant="label" style={{ color: isSelected ? accent : colors.muted }}>
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <View
        style={styles.panel}
        {...(Platform.OS === 'web' && {
          role: 'tabpanel' as const,
          'aria-labelledby': `${id}-${value}`,
        })}
      >
        {children}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  // A ScrollView takes all the height it can get.
  bar: { flexGrow: 0, flexShrink: 0, borderBottomWidth: 1 },
  tabs: { flexDirection: 'row' },
  tab: {
    ...FOCUS_INSIDE,
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
    borderBottomWidth: 3,
    borderColor: 'transparent',
  },
  panel: { flexGrow: 1, flexShrink: 1 },
  pressed: { opacity: 0.6 },
});
