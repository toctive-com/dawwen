// SPDX-License-Identifier: AGPL-3.0-only
import type { Direction } from '@dawwen/i18n';
import { type ComponentRef, useEffect, useId, useRef } from 'react';
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { contentStyle, sideOf, useDirection } from '../direction.js';
import { Icon } from '../icons/icon.js';
import { useTheme } from '../theme.js';
import { RADII, SPACING, textStyle } from '../tokens.js';
import { scriptOf } from '../typography.js';
import { Text } from './text.js';

export interface TextFieldProps extends Pick<
  TextInputProps,
  | 'autoCapitalize'
  | 'autoComplete'
  | 'autoFocus'
  | 'inputMode'
  | 'maxLength'
  | 'onBlur'
  | 'onSubmitEditing'
  | 'placeholder'
  | 'returnKeyType'
  | 'secureTextEntry'
  | 'testID'
> {
  /** Always visible: a placeholder goes away when somebody types. */
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  hint?: string | undefined;
  /** What is wrong and how to fix it. */
  error?: string | undefined;
  isDisabled?: boolean;
  /** For addresses, links and codes, which have one direction in every language. */
  direction?: Direction;
}

/** One line. The text starts where its own language starts. */
export const TextField = (props: TextFieldProps) => <Field {...props} isMultiline={false} />;

/** Several lines. Each paragraph starts where its own language starts. */
export const TextArea = (props: Omit<TextFieldProps, 'direction' | 'secureTextEntry'>) => (
  <Field {...props} isMultiline />
);

function Field({
  label,
  value,
  hint,
  error,
  isDisabled = false,
  isMultiline,
  direction: fixed,
  placeholder = '',
  ...input
}: TextFieldProps & { isMultiline: boolean }) {
  const { colors } = useTheme();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const messageId = useId();
  const message = error ?? hint;
  // Browsers and Android read an alert by themselves.
  useEffect(() => {
    if (Platform.OS === 'ios' && error !== undefined) {
      AccessibilityInfo.announceForAccessibility(error);
    }
  }, [error]);
  const interfaceDirection = useDirection();
  const shown = value || placeholder;
  const script = scriptOf(shown, interfaceDirection === 'rtl' ? 'arabic' : 'latin');
  // The system finds the direction of each paragraph, but on iOS not the one of a placeholder (docs/spikes/RTL.md).
  const side = fixed
    ? { writingDirection: fixed, textAlign: sideOf('start', fixed) }
    : isMultiline && value !== ''
      ? undefined
      : contentStyle(shown, interfaceDirection);
  return (
    <View style={styles.field}>
      <View
        onStartShouldSetResponder={() => !isDisabled}
        onResponderRelease={() => inputRef.current?.focus()}
      >
        <Text variant="label">{label}</Text>
      </View>
      <TextInput
        ref={inputRef}
        {...input}
        value={value}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        multiline={isMultiline}
        editable={!isDisabled}
        aria-label={label}
        aria-disabled={isDisabled}
        // Screen readers on phones have no word for "invalid", so they read the message with the field.
        accessibilityHint={message}
        {...(Platform.OS === 'web' && {
          'aria-invalid': error !== undefined,
          'aria-describedby': message === undefined ? undefined : messageId,
        })}
        style={[
          textStyle('body', script, Platform.OS === 'web'),
          styles.input,
          isMultiline && styles.area,
          side,
          {
            color: colors.text,
            backgroundColor: colors.surface,
            borderColor: error === undefined ? colors.control : colors.danger,
          },
          isDisabled && styles.disabled,
        ]}
      />
      {error === undefined ? (
        hint !== undefined && (
          <Text variant="caption" color="muted" id={messageId}>
            {hint}
          </Text>
        )
      ) : (
        <View id={messageId} role="alert" aria-live="assertive" style={styles.error}>
          <Icon name="circle-alert" size={16} color={colors.danger} />
          <Text variant="caption" color="danger" style={styles.message}>
            {error}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: SPACING.xs },
  input: {
    minHeight: 48,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADII.md,
  },
  area: { minHeight: 112, textAlignVertical: 'top' },
  disabled: { opacity: 0.6 },
  error: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  message: { flexShrink: 1 },
});
