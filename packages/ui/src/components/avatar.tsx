// SPDX-License-Identifier: AGPL-3.0-only
import { Text as NativeText, Platform, StyleSheet, View } from 'react-native';
import { Icon } from '../icons/icon.js';
import { initialsOf } from '../initials.js';
import { useAccent } from '../theme.js';
import { RADII } from '../tokens.js';
import { fontStyle, scriptOf } from '../typography.js';

export interface AvatarProps {
  name: string;
  size?: number;
  /** Set it when the name is not written next to it, so that screen readers say it. */
  isAlone?: boolean;
}

export function Avatar({ name, size = 40, isAlone = false }: AvatarProps) {
  const { accent, onAccent } = useAccent();
  const initials = initialsOf(name);
  const font = fontStyle({
    script: scriptOf(initials, 'latin'),
    size: size * 0.4,
    weight: 'semibold',
    web: Platform.OS === 'web',
  });
  return (
    <View
      {...(isAlone
        ? { role: 'img' as const, 'aria-label': name, accessible: true }
        : { 'aria-hidden': true, importantForAccessibility: 'no-hide-descendants' as const })}
      style={[styles.circle, { width: size, height: size, backgroundColor: accent }]}
    >
      {initials === '' ? (
        <Icon name="user" size={size * 0.5} color={onAccent} />
      ) : (
        // It is a picture: larger letters would not fit in the circle.
        <NativeText allowFontScaling={false} style={[font, { color: onAccent }]}>
          {initials}
        </NativeText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', borderRadius: RADII.full },
});
