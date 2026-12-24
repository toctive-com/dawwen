// SPDX-License-Identifier: AGPL-3.0-only
// Sign in with the emailed code (F0.4) or a passkey of this browser (T0.4-05). Google and Apple join with T0.4-06.
import { isolate } from '@dawwen/i18n';
import { Button, Text, TextField } from '@dawwen/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AuthPage, Notice } from '../src/auth/auth-page';
import { failureText, isCancelled, isEmail, reasonText, westernDigits } from '../src/auth/messages';
import { passkeys } from '../src/auth/passkey';
import { useSession, useSessionManager } from '../src/auth/provider';
import { useI18n, useLanguageSetting } from '../src/i18n';

type Step = 'email' | 'code';

export default function SignInScreen() {
  const i18n = useI18n();
  const { t } = i18n;
  const { locale } = useLanguageSetting();
  const manager = useSessionManager();
  const session = useSession();
  const [step, setStep] = useState<Step>(manager.pendingEmail ? 'code' : 'email');
  const [email, setEmail] = useState(manager.pendingEmail ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [isBusy, setBusy] = useState(false);
  const [isResent, setResent] = useState(false);
  const reason = session.status === 'signed_out' ? reasonText(i18n, session.reason) : undefined;

  const run = async (work: () => Promise<void>, refused: string) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (failure) {
      setError(failureText(i18n, failure, refused));
    } finally {
      setBusy(false);
    }
  };

  const send = (isAgain: boolean) => {
    const address = email.trim();
    if (!isEmail(address)) {
      setError(t('sign_in.email_invalid'));
      return;
    }
    void run(async () => {
      await manager.requestLink(address);
      setEmail(address);
      setCode('');
      setResent(isAgain);
      setStep('code');
    }, t('sign_in.email_invalid'));
  };

  const submit = () => {
    const digits = westernDigits(code.trim());
    if (!/^\d{6}$/.test(digits)) {
      setError(t('sign_in.code_invalid'));
      return;
    }
    // On success the session changes, and the layout leaves this page.
    void run(() => manager.verifyCode(digits, locale), t('sign_in.code_wrong'));
  };

  const signInWithPasskey = () => {
    setBusy(true);
    setError(undefined);
    // On success the session changes, and the layout leaves this page.
    manager
      .signInWithPasskey(locale, passkeys)
      .catch((failure: unknown) => {
        setError(
          isCancelled(failure)
            ? t('sign_in.passkey_cancelled')
            : failureText(i18n, failure, t('sign_in.passkey_failed')),
        );
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const otherEmail = () => {
    manager.forgetRequest();
    setError(undefined);
    setResent(false);
    setStep('email');
  };

  if (step === 'email') {
    return (
      <AuthPage title={t('sign_in.title')}>
        {reason !== undefined && <Notice testID="sign-in-reason">{reason}</Notice>}
        <Text color="muted">{t('sign_in.intro')}</Text>
        <TextField
          label={t('sign_in.email')}
          value={email}
          onChangeText={setEmail}
          error={error}
          direction="ltr"
          inputMode="email"
          autoCapitalize="none"
          autoComplete="email"
          autoFocus
          returnKeyType="send"
          maxLength={254}
          onSubmitEditing={() => {
            send(false);
          }}
          testID="sign-in-email"
        />
        <Button
          kind="primary"
          label={t('sign_in.send')}
          isBusy={isBusy}
          onPress={() => {
            send(false);
          }}
          testID="sign-in-send"
        />
        {passkeys.isSupported() && (
          <Button
            kind="secondary"
            label={t('sign_in.passkey')}
            isDisabled={isBusy}
            onPress={signInWithPasskey}
            testID="sign-in-passkey"
          />
        )}
      </AuthPage>
    );
  }

  return (
    <AuthPage title={t('sign_in.sent_title')}>
      <Text testID="sign-in-sent">
        {isResent ? t('sign_in.resent') : t('sign_in.sent_body', { email: isolate(email) })}
      </Text>
      <TextField
        label={t('sign_in.code')}
        value={code}
        onChangeText={setCode}
        error={error}
        hint={t('sign_in.code_hint')}
        direction="ltr"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        returnKeyType="go"
        maxLength={6}
        onSubmitEditing={submit}
        testID="sign-in-code"
      />
      <Button
        kind="primary"
        label={t('sign_in.submit')}
        isBusy={isBusy}
        onPress={submit}
        testID="sign-in-submit"
      />
      <View style={styles.row}>
        <Button
          kind="quiet"
          label={t('sign_in.resend')}
          isDisabled={isBusy}
          onPress={() => {
            send(true);
          }}
          testID="sign-in-resend"
        />
        <Button
          kind="quiet"
          label={t('sign_in.other_email')}
          isDisabled={isBusy}
          onPress={otherEmail}
          testID="sign-in-other-email"
        />
      </View>
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
});
