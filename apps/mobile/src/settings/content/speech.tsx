// SPDX-License-Identifier: AGPL-3.0-only
// Settings → AI models → speech providers (F0.9, T0.9-09): turn each direct provider on or off, give Azure its region,
// paste a key once (write-only: the field empties and the key never comes back), and test the connection with a
// 3-second Arabic sentence. Online only: none of this is synced.
import { RequestError } from '@dawwen/api-client';
import { errorText } from '@dawwen/i18n';
import { Badge, Button, SegmentedControl, SPACING, Text, TextField, useToast } from '@dawwen/ui';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSession } from '../../auth/provider';
import { useI18n } from '../../i18n';
import { useReaderFormat } from '../../notifications/unread';
import {
  type SpeechProvider,
  type SpeechProviderId,
  type SpeechTest,
  useSpeechApi,
} from '../speech/api';

const codeOf = (failure: unknown) =>
  failure instanceof RequestError ? failure.code : 'E_INTERNAL';

/** The same rule as the server: it becomes part of a host name. */
const REGION = /^[a-z][a-z0-9]{2,30}$/;
/** Printable, no spaces, as the server checks; the server is the judge. */
const KEY = /^[\x21-\x7e]{8,512}$/;

export function SpeechProvidersSection() {
  const i18n = useI18n();
  const { t } = i18n;
  const api = useSpeechApi();
  const session = useSession();
  const [providers, setProviders] = useState<SpeechProvider[]>();
  const [canStoreKeys, setCanStoreKeys] = useState(true);
  const [error, setError] = useState<string>();

  const isSignedIn = session.status === 'signed_in';
  useEffect(() => {
    if (!isSignedIn) return;
    api.list().then(
      (list) => {
        setProviders(list.providers);
        setCanStoreKeys(list.can_store_keys);
      },
      (failure: unknown) => {
        setError(errorText(i18n, codeOf(failure)));
      },
    );
  }, [isSignedIn, api, i18n]);

  const update = useCallback((next: SpeechProvider) => {
    setProviders((list) => list?.map((one) => (one.provider === next.provider ? next : one)));
  }, []);

  return (
    <View style={styles.section} testID="speech-providers">
      <View style={styles.texts}>
        <Text variant="title" isHeading>
          {t('speech.heading')}
        </Text>
        <Text color="muted">{t('speech.intro')}</Text>
        <Text color="muted" testID="speech-cost-rule">
          {t('speech.cost_rule')}
        </Text>
      </View>
      {!canStoreKeys && (
        <Text color="danger" testID="speech-no-master-key">
          {t('speech.no_master_key')}
        </Text>
      )}
      {error !== undefined && (
        <Text color="danger" testID="speech-error">
          {error}
        </Text>
      )}
      {providers?.map((provider) => (
        <ProviderCard
          key={provider.provider}
          provider={provider}
          canStoreKeys={canStoreKeys}
          onChange={update}
        />
      ))}
    </View>
  );
}

function ProviderCard({
  provider,
  canStoreKeys,
  onChange,
}: {
  provider: SpeechProvider;
  canStoreKeys: boolean;
  onChange: (next: SpeechProvider) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const api = useSpeechApi();
  const toast = useToast();
  const { format } = useReaderFormat();
  const id = provider.provider;
  const name = nameOf(t, id);
  const [key, setKey] = useState('');
  const [isReplacing, setReplacing] = useState(false);
  const [region, setRegion] = useState(provider.region ?? '');
  const [busy, setBusy] = useState<'switch' | 'key' | 'region' | 'remove' | 'test'>();
  const [error, setError] = useState<string>();
  const [test, setTest] = useState<SpeechTest>();

  const run = async (what: NonNullable<typeof busy>, work: () => Promise<void>) => {
    setBusy(what);
    setError(undefined);
    try {
      await work();
    } catch (failure) {
      setError(errorText(i18n, codeOf(failure)));
    } finally {
      setBusy(undefined);
    }
  };

  const keyIsValid = KEY.test(key.trim());
  const saveKey = () =>
    run('key', async () => {
      const next = await api.setKey(id, key.trim());
      // The key leaves this device here, and nothing keeps it.
      setKey('');
      setReplacing(false);
      setTest(undefined);
      onChange(next);
      toast.show({ message: t('speech.key_saved'), tone: 'success' });
    });

  const regionIsValid = REGION.test(region);
  const showKeyField = !provider.key.set || isReplacing;
  const state = !provider.enabled
    ? { label: t('speech.state_off'), tone: 'neutral' as const }
    : !provider.key.set
      ? { label: t('speech.state_needs_key'), tone: 'warning' as const }
      : provider.needs_region && provider.region === null
        ? { label: t('speech.state_needs_region'), tone: 'warning' as const }
        : { label: t('speech.state_ready'), tone: 'success' as const };

  return (
    <View style={styles.card} testID={`speech-${id}`}>
      <View style={styles.row}>
        <Text variant="label" isHeading>
          {name}
        </Text>
        <Badge label={state.label} tone={state.tone} />
      </View>
      <SegmentedControl
        label={t('speech.switch_label', { provider: name })}
        options={[
          { value: 'on', label: t('speech.on') },
          { value: 'off', label: t('speech.off') },
        ]}
        value={provider.enabled ? 'on' : 'off'}
        onChange={(value) => {
          if (busy) return;
          void run('switch', async () => {
            onChange(await api.change(id, { enabled: value === 'on' }));
          });
        }}
        testID={`speech-${id}-switch`}
      />

      {provider.needs_region && (
        <View style={styles.texts}>
          <TextField
            label={t('speech.region_label')}
            value={region}
            onChangeText={setRegion}
            hint={t('speech.region_hint')}
            error={region && !regionIsValid ? t('speech.region_invalid') : undefined}
            autoCapitalize="none"
            direction="ltr"
            testID={`speech-${id}-region`}
          />
          <Button
            kind="secondary"
            label={t('speech.region_save')}
            isDisabled={!regionIsValid || region === provider.region}
            isBusy={busy === 'region'}
            onPress={() =>
              void run('region', async () => {
                onChange(await api.change(id, { enabled: provider.enabled, region }));
              })
            }
            testID={`speech-${id}-region-save`}
          />
        </View>
      )}

      <Text color="muted" testID={`speech-${id}-key-state`}>
        {provider.key.set_at === null
          ? t('speech.key_none')
          : t('speech.key_set', {
              time: format.relativeTime(new Date(provider.key.set_at), {
                now: new Date(),
                dayStart: '00:00',
              }),
            })}
      </Text>
      {canStoreKeys && showKeyField && (
        <View style={styles.texts}>
          <TextField
            label={t('speech.key_label')}
            value={key}
            onChangeText={setKey}
            hint={t('speech.key_hint')}
            error={key && !keyIsValid ? t('speech.key_invalid') : undefined}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="off"
            direction="ltr"
            testID={`speech-${id}-key`}
          />
          <View style={styles.row}>
            <Button
              label={t('speech.key_save')}
              isDisabled={!keyIsValid}
              isBusy={busy === 'key'}
              onPress={() => void saveKey()}
              testID={`speech-${id}-key-save`}
            />
            {isReplacing && (
              <Button
                kind="quiet"
                label={t('speech.key_cancel')}
                onPress={() => {
                  setKey('');
                  setReplacing(false);
                }}
                testID={`speech-${id}-key-cancel`}
              />
            )}
          </View>
        </View>
      )}
      {canStoreKeys && provider.key.set && !isReplacing && (
        <View style={styles.row}>
          <Button
            kind="secondary"
            label={t('speech.key_replace')}
            onPress={() => {
              setReplacing(true);
            }}
            testID={`speech-${id}-key-replace`}
          />
          <Button
            kind="danger"
            label={t('speech.key_remove')}
            isBusy={busy === 'remove'}
            onPress={() =>
              void run('remove', async () => {
                onChange(await api.removeKey(id));
                setTest(undefined);
                toast.show({ message: t('speech.key_removed'), tone: 'success' });
              })
            }
            testID={`speech-${id}-key-remove`}
          />
        </View>
      )}

      {canStoreKeys && provider.key.set && (
        <View style={styles.texts}>
          <Text color="muted">{t('speech.test_about')}</Text>
          <Button
            kind="secondary"
            label={t('speech.test')}
            isDisabled={provider.needs_region && provider.region === null}
            isBusy={busy === 'test'}
            onPress={() =>
              void run('test', async () => {
                setTest(await api.test(id));
              })
            }
            testID={`speech-${id}-test`}
          />
          {test && (
            <Text color={test.ok ? 'success' : 'danger'} testID={`speech-${id}-test-result`}>
              {test.ok
                ? t('speech.test_ok', {
                    heard: test.heard ?? '',
                    seconds: format.number(Math.round(test.latency_ms / 100) / 10),
                  })
                : failureText(t, test.reason)}
            </Text>
          )}
        </View>
      )}
      {error !== undefined && (
        <Text color="danger" testID={`speech-${id}-error`}>
          {error}
        </Text>
      )}
    </View>
  );
}

type T = ReturnType<typeof useI18n>['t'];

function nameOf(t: T, id: SpeechProviderId): string {
  switch (id) {
    case 'elevenlabs':
      return t('speech.name_elevenlabs');
    case 'azure':
      return t('speech.name_azure');
    case 'google':
      return t('speech.name_google');
    case 'soniox':
      return t('speech.name_soniox');
  }
}

function failureText(t: T, reason: SpeechTest['reason']): string {
  switch (reason) {
    case 'key_rejected':
      return t('speech.test_key_rejected');
    case 'key_unreadable':
      return t('speech.test_key_unreadable');
    case 'rate_limited':
      return t('speech.test_rate_limited');
    case 'request_rejected':
      return t('speech.test_request_rejected');
    case 'timeout':
      return t('speech.test_timeout');
    case 'unreachable':
      return t('speech.test_unreachable');
    case 'empty_transcript':
      return t('speech.test_empty_transcript');
    case 'provider_error':
    case null:
      return t('speech.test_provider_error');
  }
}

const styles = StyleSheet.create({
  section: { gap: SPACING.lg, alignSelf: 'stretch' },
  texts: { gap: SPACING.xs, alignSelf: 'stretch' },
  card: { gap: SPACING.md, alignSelf: 'stretch' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
});
