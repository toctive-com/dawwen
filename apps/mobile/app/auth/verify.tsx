// SPDX-License-Identifier: AGPL-3.0-only
// The page of the emailed link. Opening it changes nothing, so a mail scanner that fetches it signs nobody in and uses
// nothing up; only the tap sends `POST /v1/auth/magic-link/verify` (F0.4 AC 12).
import { Button, Text } from '@dawwen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { AuthPage, Notice } from '../../src/auth/auth-page';
import { failureText } from '../../src/auth/messages';
import { useSessionManager } from '../../src/auth/provider';
import { forgetLinkToken, useLinkToken } from '../../src/auth/link-token';
import { useI18n, useLanguageSetting } from '../../src/i18n';

export default function VerifyLinkScreen() {
  const i18n = useI18n();
  const { t } = i18n;
  const { locale } = useLanguageSetting();
  const manager = useSessionManager();
  const token = useLinkToken();
  const [error, setError] = useState<string>();
  const [isBusy, setBusy] = useState(false);

  const signIn = async (linkToken: string) => {
    setBusy(true);
    setError(undefined);
    try {
      await manager.verifyLink(linkToken, locale);
      forgetLinkToken();
      router.replace('/');
    } catch (failure) {
      setError(failureText(i18n, failure, t('sign_in.link_used')));
      setBusy(false);
    }
  };

  const toSignIn = (
    <Button
      kind={token ? 'quiet' : 'primary'}
      label={t('sign_in.to_sign_in')}
      onPress={() => {
        forgetLinkToken();
        router.replace('/sign-in');
      }}
      testID="verify-to-sign-in"
    />
  );

  if (!token) {
    return (
      <AuthPage title={t('sign_in.link_title')}>
        <Notice testID="verify-error">{t('sign_in.link_missing')}</Notice>
        {toSignIn}
      </AuthPage>
    );
  }
  return (
    <AuthPage title={t('sign_in.link_title')}>
      <Text>{t('sign_in.link_body')}</Text>
      {error !== undefined && <Notice testID="verify-error">{error}</Notice>}
      <Button
        kind="primary"
        label={t('sign_in.submit')}
        isBusy={isBusy}
        onPress={() => void signIn(token)}
        testID="verify-submit"
      />
      {error !== undefined && toSignIn}
    </AuthPage>
  );
}
