// SPDX-License-Identifier: AGPL-3.0-only
// The colour and the icon of a workspace (F4.1 "Fields"): one of the 12 colours of the palette and one of the icons of
// `workspaceIconSchema`. Each choice is a radio with its name, so the colour is never the only signal (WCAG 1.4.1).
import type { WorkspaceColor, WorkspaceIcon } from '@dawwen/core';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { arrowKeys, tabStop } from '../arrow-keys.js';
import { useDirection } from '../direction.js';
import { Icon } from '../icons/icon.js';
import { WORKSPACE_ICONS } from '../icons/workspace-icons.js';
import { useTheme } from '../theme.js';
import { RADII, SPACING } from '../tokens.js';
import { textOn, WORKSPACE_COLORS } from '../workspace-colors.js';
import { Text } from './text.js';

/** Large enough for a finger on every platform. */
const TARGET = 48;
const SWATCH = 36;

/** In the order of `workspaceColorSchema` and `workspaceIconSchema`, whose records these are. */
const COLORS = Object.keys(WORKSPACE_COLORS.light) as WorkspaceColor[];
const ICONS = Object.keys(WORKSPACE_ICONS) as WorkspaceIcon[];

export interface WorkspaceColorPickerProps {
  /** The question, for example "Colour". It is shown above the choices. */
  label: string;
  value: WorkspaceColor;
  onChange: (color: WorkspaceColor) => void;
  /** The name of each colour, which screen readers say. */
  colorLabel: (color: WorkspaceColor) => string;
  testID?: string;
}

export function WorkspaceColorPicker({
  label,
  value,
  onChange,
  colorLabel,
  testID,
}: WorkspaceColorPickerProps) {
  const { name: theme, colors } = useTheme();
  return (
    <Choices label={label} testID={testID}>
      {COLORS.map((color) => {
        const fill = WORKSPACE_COLORS[theme][color];
        const isSelected = color === value;
        return (
          <Choice
            key={color}
            label={colorLabel(color)}
            isSelected={isSelected}
            onPress={() => onChange(color)}
            testID={testID && `${testID}-${color}`}
          >
            <View
              style={[
                styles.swatch,
                { backgroundColor: fill },
                isSelected && { borderColor: colors.text, borderWidth: 2 },
              ]}
            >
              {isSelected && <Icon name="check" size={18} color={textOn(fill)} />}
            </View>
          </Choice>
        );
      })}
    </Choices>
  );
}

export interface WorkspaceIconPickerProps {
  label: string;
  value: WorkspaceIcon;
  /** The chosen icon shows on it, as on the badge of the workspace. */
  color: WorkspaceColor;
  onChange: (icon: WorkspaceIcon) => void;
  /** What each icon shows, which screen readers say. */
  iconLabel: (icon: WorkspaceIcon) => string;
  testID?: string;
}

export function WorkspaceIconPicker({
  label,
  value,
  color,
  onChange,
  iconLabel,
  testID,
}: WorkspaceIconPickerProps) {
  const { name: theme, colors } = useTheme();
  const fill = WORKSPACE_COLORS[theme][color];
  return (
    <Choices label={label} testID={testID}>
      {ICONS.map((icon) => {
        const isSelected = icon === value;
        return (
          <Choice
            key={icon}
            label={iconLabel(icon)}
            isSelected={isSelected}
            onPress={() => onChange(icon)}
            testID={testID && `${testID}-${icon}`}
          >
            <View
              style={[
                styles.tile,
                isSelected
                  ? { backgroundColor: fill }
                  : {
                      backgroundColor: colors.surface,
                      borderColor: colors.control,
                      borderWidth: 1,
                    },
              ]}
            >
              <Icon name={icon} size={20} color={isSelected ? textOn(fill) : colors.text} />
            </View>
          </Choice>
        );
      })}
    </Choices>
  );
}

function Choices({
  label,
  testID,
  children,
}: {
  label: string;
  testID?: string | undefined;
  children: ReactNode;
}) {
  const direction = useDirection();
  return (
    <View style={styles.field}>
      {/* The group says its name to screen readers itself. */}
      <View aria-hidden importantForAccessibility="no-hide-descendants">
        <Text variant="label">{label}</Text>
      </View>
      <View
        role="radiogroup"
        aria-label={label}
        testID={testID}
        {...arrowKeys('radio', { direction, selects: true })}
        style={styles.grid}
      >
        {children}
      </View>
    </View>
  );
}

function Choice({
  label,
  isSelected,
  onPress,
  testID,
  children,
}: {
  label: string;
  isSelected: boolean;
  onPress: () => void;
  testID?: string | undefined;
  children: ReactNode;
}) {
  return (
    <Pressable
      role="radio"
      aria-label={label}
      aria-checked={isSelected}
      {...tabStop(isSelected)}
      onPress={() => {
        if (!isSelected) onPress();
      }}
      testID={testID}
      style={({ pressed }) => [styles.target, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { gap: SPACING.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  target: { width: TARGET, height: TARGET, alignItems: 'center', justifyContent: 'center' },
  swatch: {
    width: SWATCH,
    height: SWATCH,
    borderRadius: RADII.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tile: {
    width: 40,
    height: 40,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
});
