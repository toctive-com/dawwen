// SPDX-License-Identifier: AGPL-3.0-only
// The account's passkeys (T0.4-05): add one with this browser, remove one. Until Settings → Account (T0.9-01) the home
// screen links here. Both changes are covered by step-up: adding needs Level 1 for the first passkey and Level 2 once
// there is one, removing always needs Level 2 (02-architecture §4.2).
import { RequestError } from '@dawwen/api-client';
import { createFormat, errorText } from '@dawwen/i18n';
import { Button, ListItem, Text, useToast } from '@dawwen/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { Passkey, PasskeyCreationOptions } from '../src/auth/types';
import { AuthPage, Notice } from '../src/auth/auth-page';
import { isCancelled, stepUpOf } from '../src/auth/messages';
import { passkeys as platformPasskeys } from '../src/auth/passkey';
import { useAccountApi, useSession } from '../src/auth/provider';
import { StepUpPanel, type StepUpRequest } from '../src/auth/step-up';
import { useI18n } from '../src/i18n';

/** A change that waits for step-up, and what runs once it is proved. */
interface Waiting {
  request: StepUpRequest;
  afterProof: () => Promise<void>;
}

export default function PasskeysScreen() {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const account = useAccountApi();
  const session = useSession();
  const toast = useToast();
  const [list, setList] = useState<Passkey[]>();
  const [error, setError] = useState<string>();
  const [isBusy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<Waiting>();
  /** The options of adding a passkey, fetched after the step-up so the next tap calls WebAuthn at once. */
  const [prepared, setPrepared] = useState<PasskeyCreationOptions>();
  const isSupported = platformPasskeys.isSupported();
  const format = useMemo(
    () => createFormat({ locale, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    [locale],
  );

  const textOf = useCallback(
    (failure: unknown) => {
      if (isCancelled(failure)) return t('passkeys.cancelled');
      if (failure instanceof RequestError) {
        return failure.details.fields?.includes('credential')
          ? t('passkeys.failed')
          : errorText(i18n, failure.code);
      }
      return t('passkeys.failed');
    },
    [i18n, t],
  );

  const load = useCallback(async () => {
    try {
      setList(await account.passkeys());
    } catch (failure) {
      setError(textOf(failure));
    }
  }, [account, textOf]);

  // A page opened at its address renders while the stored session is still read.
  const isSignedIn = session.status === 'signed_in';
  useEffect(() => {
    if (!isSignedIn) return;
    account.passkeys().then(setList, (failure: unknown) => {
      setError(textOf(failure));
    });
  }, [isSignedIn, account, textOf]);

  /** Runs a change; a refusal for step-up shows "Confirm it is you", then runs `afterProof` (the change again). */
  const change = async (work: () => Promise<void>, afterProof = work) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
      setWaiting(undefined);
    } catch (failure) {
      const request = stepUpOf(failure);
      if (request) setWaiting({ request, afterProof });
      else {
        setWaiting(undefined);
        setError(textOf(failure));
      }
    } finally {
      setBusy(false);
    }
  };

  // Browsers (Safari above all) let WebAuthn start only soon after a tap. After a step-up the change does not run by
  // itself: the options are fetched, and the next tap on "Add a passkey" calls WebAuthn without waiting for the network.
  const add = () => {
    const ready = prepared;
    setPrepared(undefined);
    void change(
      async () => {
        const options = ready ?? (await account.registerOptions());
        const credential = await platformPasskeys.create(options);
        await account.register({ credential });
        toast.show({ message: t('passkeys.added'), tone: 'success' });
        await load();
      },
      async () => {
        setPrepared(await account.registerOptions());
      },
    );
  };

  const remove = (id: string) =>
    void change(async () => {
      await account.removePasskey(id);
      toast.show({ message: t('passkeys.removed') });
      await load();
    });

  if (waiting) {
    return (
      <AuthPage title={t('passkeys.title')}>
        <StepUpPanel
          request={waiting.request}
          isWorking={isBusy}
          onProved={() => void change(waiting.afterProof)}
          onCancel={() => {
            setWaiting(undefined);
          }}
        />
      </AuthPage>
    );
  }

  return (
    <AuthPage title={t('passkeys.title')}>
      <Text color="muted">{t('passkeys.intro')}</Text>
      {!isSupported && <Notice testID="passkeys-unsupported">{t('passkeys.unsupported')}</Notice>}
      {error !== undefined && <Notice testID="passkeys-error">{error}</Notice>}
      {prepared !== undefined && (
        <Notice testID="passkeys-confirmed">{t('passkeys.confirmed')}</Notice>
      )}
      {list?.length === 0 && (
        <Text color="muted" testID="passkeys-empty">
          {t('passkeys.empty')}
        </Text>
      )}
      {list !== undefined && list.length > 0 && (
        <View testID="passkeys-list">
          {list.map((passkey) => (
            <ListItem
              key={passkey.id}
              title={passkey.name ?? t('passkeys.item')}
              subtitle={t('passkeys.added_on', {
                date: format.date(new Date(passkey.created_at), { weekday: false, year: true }),
              })}
              trailing={
                <Button
                  kind="quiet"
                  label={t('passkeys.remove')}
                  isDisabled={isBusy}
                  onPress={() => {
                    remove(passkey.id);
                  }}
                  testID={`passkey-remove-${passkey.id}`}
                />
              }
              testID="passkey"
            />
          ))}
        </View>
      )}
      {isSupported && (
        <Button
          kind="primary"
          label={t('passkeys.add')}
          isBusy={isBusy}
          onPress={add}
          testID="passkeys-add"
        />
      )}
      <Button
        kind="quiet"
        label={t('passkeys.back')}
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/');
        }}
        testID="passkeys-back"
      />
    </AuthPage>
  );
}
