// SPDX-License-Identifier: AGPL-3.0-only
// Shows the design tokens in every theme. Open /dev/tokens in a development build; see docs/design-system.md.
import { type ThemeChoice, themeSchema } from '@dawwen/core';
import {
  type Colors,
  COLORS,
  ELEVATION,
  RADII,
  SPACING,
  TEXT,
  textStyle,
  textOn,
  type TextVariant,
  type ThemeName,
  useTheme,
  WORKSPACE_COLORS,
} from '@dawwen/ui';
import { Redirect } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useThemeSetting } from '../../src/theme';

const web = Platform.OS === 'web';
const SAMPLE = {
  task: 'كلّم المورد بكرة الصبح',
  details: 'من ساعتين · 3 مهام',
  field: 'حقل',
  focus: 'التركيز',
  toast: 'اتسجّل',
  workspace: 'المطعم',
};
const CHOICES: Record<ThemeChoice, string> = {
  light: 'use light',
  dark: 'use dark',
  system: 'use system',
};
const FILLS = [
  ['accent', 'onAccent', 'سجّل'],
  ['danger', 'onDanger', 'احذف التسجيل'],
  ['warning', 'onWarning', 'متأخر'],
  ['success', 'onSuccess', 'خلصت'],
] as const;

export default function TokensScreen() {
  if (!__DEV__) return <Redirect href="/" />;
  return (
    <ScrollView testID="tokens">
      <View style={styles.row}>
        {themeSchema.options.map((option) => (
          <ChoiceButton key={option} option={option} />
        ))}
      </View>
      {(Object.keys(COLORS) as ThemeName[]).map((name) => (
        <Theme key={name} name={name} />
      ))}
    </ScrollView>
  );
}

/** Changes the theme of the app itself. */
function ChoiceButton({ option }: { option: ThemeChoice }) {
  const { choice, setChoice } = useThemeSetting();
  const { colors } = useTheme();
  const selected = choice === option;
  const style = selected
    ? { backgroundColor: colors.accent, color: colors.onAccent }
    : { backgroundColor: colors.surface, color: colors.text };
  return (
    <Pressable role="radio" aria-checked={selected} onPress={() => setChoice(option)}>
      <Text style={[styles.pill, textStyle('label', 'latin', web), style]}>{CHOICES[option]}</Text>
    </Pressable>
  );
}

function Theme({ name }: { name: ThemeName }) {
  const colors: Colors = COLORS[name];
  const label = textStyle('label', 'arabic', web);
  return (
    <View style={[styles.theme, { backgroundColor: colors.background }]}>
      <Text style={[textStyle('heading', 'latin', web), { color: colors.text }]}>{name}</Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {(Object.keys(TEXT) as TextVariant[]).map((variant) => (
          <Text
            key={variant}
            style={[styles.arabic, textStyle(variant, 'arabic', web), { color: colors.text }]}
          >
            {SAMPLE.task}
          </Text>
        ))}
        <Text style={[styles.arabic, label, { color: colors.muted }]}>{SAMPLE.details}</Text>
      </View>
      <View style={styles.row}>
        {FILLS.map(([fill, on, text]) => (
          <View key={fill} style={styles.column}>
            <Text
              style={[styles.pill, label, { backgroundColor: colors[fill], color: colors[on] }]}
            >
              {text}
            </Text>
            <Text style={[label, { color: colors[fill] }]}>{text}</Text>
          </View>
        ))}
      </View>
      <View style={styles.row}>
        <Text style={[styles.box, label, { borderColor: colors.control, color: colors.text }]}>
          {SAMPLE.field}
        </Text>
        <Text style={[styles.box, label, { borderColor: colors.focus, color: colors.text }]}>
          {SAMPLE.focus}
        </Text>
        <Text
          style={[styles.raised, label, { backgroundColor: colors.raised, color: colors.text }]}
        >
          {SAMPLE.toast}
        </Text>
      </View>
      <View style={styles.row}>
        {Object.entries(WORKSPACE_COLORS[name]).map(([color, value]) => (
          <View key={color} style={styles.column}>
            <Text style={[styles.pill, label, { backgroundColor: value, color: textOn(value) }]}>
              {SAMPLE.workspace}
            </Text>
            <Text style={[textStyle('caption', 'latin', web), { color: value }]}>{color}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  theme: { padding: SPACING.lg, gap: SPACING.lg },
  card: { padding: SPACING.lg, gap: SPACING.sm, borderWidth: 1, borderRadius: RADII.md },
  arabic: { writingDirection: 'rtl' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md, padding: SPACING.xs },
  column: { alignItems: 'center', gap: SPACING.xs },
  pill: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.full,
  },
  box: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderWidth: 2,
    borderRadius: RADII.sm,
  },
  raised: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.md,
    boxShadow: ELEVATION.high,
  },
});
