// SPDX-License-Identifier: AGPL-3.0-only
// Assistant (E0 F0.9 «المساعد», T0.9-15): how «دوّن» addresses the owner. The form of address is `ai_prefs.address_form`
// (informal «إنت» by default, D-034); the grammatical gender is the scalar `user_settings.address_gender` (stored `m`/`f`,
// NULL = unset, D-101), never seeded, so a fresh account reads neutral wording until the owner answers. Both are the
// account's and sync, written with `settings.update`. The gender also drives the app's own catalogs (F0.3) at once.
import {
  addressGenderSchema,
  CommandError,
  type GroupPatch,
  type GroupSettings,
  readSettings,
  updateSettings,
} from '@dawwen/core';
import { errorText } from '@dawwen/i18n';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import { SPACING, Text, useToast } from '@dawwen/ui';
import { RadioList } from '@dawwen/ui/radio-list';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../../i18n';
import { parseJson } from '../region';

export const ADDRESS_QUERY = 'SELECT address_gender, ai_prefs FROM user_settings LIMIT 1';

interface AddressRow {
  address_gender: string | null;
  /** JSON text: the local database keeps the groups as text. */
  ai_prefs: string | null;
}

export type AddressForm = GroupSettings<'ai_prefs'>['address_form'];

/** The values of D-101 and of the spoken form (`male`/`female`/`unset`); the column stores `m`/`f`/NULL. */
export type AddressGenderChoice = 'male' | 'female' | 'unset';

const GENDER_OF = { m: 'male', f: 'female' } as const;
const STORED_OF = { male: 'm', female: 'f', unset: null } as const satisfies Record<
  AddressGenderChoice,
  'm' | 'f' | null
>;

/** The two writes of this section: a field of `ai_prefs`, or the scalar column. */
type AddressPatch =
  | { group: 'ai_prefs'; patch: GroupPatch<'ai_prefs'> }
  | { group: 'general'; patch: { address_gender: 'm' | 'f' | null } };

export interface Address {
  form: AddressForm;
  gender: AddressGenderChoice;
}

/** A missing row, broken JSON or a value this build does not know reads as the defaults: «إنت», and unset. */
export function addressOf(row: AddressRow | undefined): Address {
  const stored = addressGenderSchema.safeParse(row?.address_gender).data;
  return {
    form: readSettings('ai_prefs', parseJson(row?.ai_prefs)).address_form,
    gender: stored === undefined ? 'unset' : GENDER_OF[stored],
  };
}

const FORMS = [
  { key: 'enta', messageKey: 'settings.address_form_enta' },
  { key: 'hadretak', messageKey: 'settings.address_form_hadretak' },
] as const satisfies readonly { key: AddressForm; messageKey: string }[];

const GENDERS = [
  { key: 'male', messageKey: 'settings.address_gender_male' },
  { key: 'female', messageKey: 'settings.address_gender_female' },
  { key: 'unset', messageKey: 'settings.address_gender_unset' },
] as const satisfies readonly { key: AddressGenderChoice; messageKey: string }[];

const isForm = (key: string): key is AddressForm => FORMS.some((form) => form.key === key);
const isGender = (key: string): key is AddressGenderChoice =>
  GENDERS.some((gender) => gender.key === key);

/** A choice with its name above it, and what it does under the name. */
function Choice({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <View style={styles.choice}>
      <Text variant="label">{label}</Text>
      <Text variant="caption" color="muted">
        {hint}
      </Text>
      <View style={styles.list}>{children}</View>
    </View>
  );
}

/**
 * The form of address and the grammatical gender. Signed out there is no account to keep them in, so nothing is shown.
 * Until the first sync brings the settings row, `settings.update` has nothing to change (`E_NOT_FOUND`): the choices wait.
 */
export function AgentAddress() {
  const i18n = useI18n();
  const { t } = i18n;
  const toast = useToast();
  const client = useSyncClient();
  const { data } = useQuery<AddressRow>(ADDRESS_QUERY);
  if (!client) return null;
  const row = data[0];
  if (!row) {
    return (
      <Text color="muted" testID="agent-address-waiting">
        {t('settings.agent_waiting')}
      </Text>
    );
  }
  const address = addressOf(row);
  // Offline it waits in the queue of the sync, like every command (F0.5). A refusal on the device says why.
  const save = (args: AddressPatch) => {
    client.write(updateSettings, args).catch((failure: unknown) => {
      const code = failure instanceof CommandError ? failure.code : 'E_INTERNAL';
      toast.show({ message: errorText(i18n, code), tone: 'danger' });
    });
  };

  return (
    <>
      <Choice label={t('settings.address_form')} hint={t('settings.address_form_hint')}>
        <View testID="agent-address-form">
          <RadioList
            label={t('settings.address_form')}
            rows={FORMS.map(({ key, messageKey }) => ({
              key,
              title: t(messageKey),
              testID: `agent-address-form-${key}`,
            }))}
            chosen={address.form}
            onChoose={(key) => {
              if (isForm(key) && key !== address.form)
                save({ group: 'ai_prefs', patch: { address_form: key } });
            }}
          />
        </View>
      </Choice>
      <Choice label={t('settings.address_gender')} hint={t('settings.address_gender_hint')}>
        <View testID="agent-address-gender">
          <RadioList
            label={t('settings.address_gender')}
            rows={GENDERS.map(({ key, messageKey }) => ({
              key,
              title: t(messageKey),
              testID: `agent-address-gender-${key}`,
            }))}
            chosen={address.gender}
            onChoose={(key) => {
              if (isGender(key) && key !== address.gender)
                save({ group: 'general', patch: { address_gender: STORED_OF[key] } });
            }}
          />
        </View>
      </Choice>
    </>
  );
}

const styles = StyleSheet.create({
  choice: { alignSelf: 'stretch', alignItems: 'flex-start', gap: SPACING.xs },
  list: { alignSelf: 'stretch' },
});
