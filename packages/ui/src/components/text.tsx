// SPDX-License-Identifier: AGPL-3.0-only
import { Children, isValidElement, type ReactNode } from 'react';
import { Platform, type StyleProp, Text as NativeText, type TextStyle } from 'react-native';
import { directionOfText } from '@dawwen/i18n';
import { textAlignOf, useDirection } from '../direction.js';
import { useTheme } from '../theme.js';
import { type Colors, textStyle, type TextVariant } from '../tokens.js';
import { scriptOf } from '../typography.js';

/**
 * The letters decide the font and, for a text of the user, the side. Those inside `<Bidi>` and nested texts count too:
 * one Arabic name needs the Arabic font.
 */
const lettersOf = (children: ReactNode): string =>
  Children.toArray(children)
    .map((child) =>
      isValidElement<{ children?: ReactNode }>(child) ? lettersOf(child.props.children) : child,
    )
    .filter((child) => typeof child === 'string' || typeof child === 'number')
    .join('');

export interface TextProps {
  children: ReactNode;
  variant?: TextVariant;
  color?: keyof Colors;
  /** A text that the user wrote. It starts where its own language starts, not where the interface does. */
  isContent?: boolean;
  /** For screen readers, which can jump from heading to heading. */
  isHeading?: boolean;
  /** Only for texts that are complete somewhere else: cut text is lost for people with large letters. */
  numberOfLines?: number;
  /** For the layout around it. Font, size and colour come from the tokens. */
  style?: StyleProp<TextStyle>;
  testID?: string;
  /** For `aria-describedby` in browsers. */
  id?: string;
}

export function Text({
  children,
  variant = 'body',
  color = 'text',
  isContent = false,
  isHeading = false,
  style,
  ...rest
}: TextProps) {
  const { colors, textScale } = useTheme();
  const direction = useDirection();
  const letters = lettersOf(children);
  const script = scriptOf(letters, direction === 'rtl' ? 'arabic' : 'latin');
  const own = isContent ? directionOfText(letters, direction) : direction;
  return (
    <NativeText
      {...rest}
      {...(isHeading && { role: 'heading' as const })}
      style={[
        textStyle(variant, script, Platform.OS === 'web', textScale),
        { writingDirection: own, textAlign: textAlignOf(own, direction) },
        { color: colors[color] },
        style,
      ]}
    >
      {children}
    </NativeText>
  );
}
