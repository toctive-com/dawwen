// SPDX-License-Identifier: AGPL-3.0-only
// "Confirm it is you" (02-architecture §4.2): what a change covered by step-up asks before it runs again. It offers only
// the ways that the server named and that this device can use.
import { RequestError } from '@dawwen/api-client';
import { errorText } from '@dawwen/i18n';
import { Button, SPACING, Text, TextField } from '@dawwen/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { isCancelled, westernDigits } from './messages';
import { passkeys } from './passkey';
import { useAccountApi } from './provider';

export interface StepUpRequest {
  level: number;
  methods: readonly string[];
}

export function StepUpPanel({
  request,
  isWorking = false,
  onProved,
  onCancel,
}: {
  request: StepUpRequest;
  /** The change runs again after the proof: nothing here may start a second one meanwhile. */
  isWorking?: boolean;
  onProved: () => void;
  onCancel: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const account = useAccountApi();
  const [isCodeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [isRunning, setRunning] = useState(false);
  const isBusy = isRunning || isWorking;
  const withPasskey = request.methods.includes('passkey') && passkeys.isSupported();
  const withCode = request.methods.includes('email_code');

  const run = async (work: () => Promise<void>) => {
    setRunning(true);
    setError(undefined);
    try {
      await work();
    } catch (failure) {
      setError(textOf(failure));
    } finally {
      setRunning(false);
    }
  };

  const textOf = (failure: unknown) => {
    if (isCancelled(failure)) return t('passkeys.cancelled');
    if (!(failure instanceof RequestError)) return t('passkeys.failed');
    if (failure.details.fields?.includes('code')) return t('sign_in.code_wrong');
    if (failure.details.fields?.includes('credential')) return t('passkeys.failed');
    return errorText(i18n, failure.code);
  };

  const proveWithPasskey = () =>
    void run(async () => {
      const credential = await passkeys.get(await account.stepUpOptions());
      await account.proveWithPasskey(credential);
      onProved();
    });

  const sendCode = () =>
    void run(async () => {
      await account.sendStepUpCode();
      setCode('');
      setCodeSent(true);
    });

  const submitCode = () => {
    const digits = westernDigits(code.trim());
    if (!/^\d{6}$/.test(digits)) {
      setError(t('sign_in.code_invalid'));
      return;
    }
    void run(async () => {
      await account.proveWithCode(digits);
      onProved();
    });
  };

  return (
    <View style={styles.panel} testID="step-up">
      <Text variant="heading" isHeading>
        {t('passkeys.confirm_title')}
      </Text>
      {withPasskey || withCode ? (
        <Text color="muted">{t('passkeys.confirm_body')}</Text>
      ) : (
        <Text testID="step-up-unavailable">{t('passkeys.confirm_unavailable')}</Text>
      )}
      {withPasskey && (
        <Button
          kind="primary"
          label={t('passkeys.confirm_passkey')}
          isBusy={isBusy}
          onPress={proveWithPasskey}
          testID="step-up-passkey"
        />
      )}
      {withCode && isCodeSent && (
        <>
          <Text testID="step-up-code-sent">{t('passkeys.code_sent')}</Text>
          <TextField
            label={t('passkeys.code')}
            value={code}
            onChangeText={setCode}
            error={error}
            direction="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            returnKeyType="go"
            maxLength={6}
            onSubmitEditing={submitCode}
            testID="step-up-code"
          />
          <Button
            kind="primary"
            label={t('passkeys.confirm_submit')}
            isBusy={isBusy}
            onPress={submitCode}
            testID="step-up-submit"
          />
        </>
      )}
      {withCode && !isCodeSent && (
        <Button
          kind={withPasskey ? 'secondary' : 'primary'}
          label={t('passkeys.confirm_send_code')}
          isBusy={isBusy}
          onPress={sendCode}
          testID="step-up-send-code"
        />
      )}
      {error !== undefined && !isCodeSent && (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Text color="danger" testID="step-up-error">
            {error}
          </Text>
        </View>
      )}
      <Button
        kind="quiet"
        label={t('passkeys.back')}
        isDisabled={isBusy}
        onPress={onCancel}
        testID="step-up-cancel"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: SPACING.lg },
});
