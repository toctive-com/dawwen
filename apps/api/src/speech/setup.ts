// SPDX-License-Identifier: AGPL-3.0-only
// What is set up of the direct speech providers of a tenant (F0.9, T0.9-09): the owner's switches in `ai_prefs` and
// whether a key is in `tenant_secrets`. Never the key itself: only `SpeechService.test` opens it.
import { needsRegion, SPEECH_PROVIDER_IDS, type SpeechProviderId, speechKeyKind } from '@dawwen/ai';
import { readSettings } from '@dawwen/core';
import { listSecrets, schema, type SecretInfo, type Transaction } from '@dawwen/db';
import { eq } from 'drizzle-orm';

export interface ProviderSetup {
  provider: SpeechProviderId;
  enabled: boolean;
  /** Azure only. */
  region: string | null;
  /** The key of the provider, if one is stored. */
  key: SecretInfo | undefined;
  /** On, with a key, and with a region where one is needed: a chain may use it. */
  usable: boolean;
}

/** The switches of the tenant's owner: only that row counts (02-architecture §2.14.2). */
async function ownerSwitches(tx: Transaction) {
  const [row] = await tx
    .select({ ai_prefs: schema.user_settings.ai_prefs })
    .from(schema.user_settings)
    .innerJoin(schema.users, eq(schema.users.id, schema.user_settings.user_id))
    .where(eq(schema.users.role, 'owner'))
    .orderBy(schema.users.created_at)
    .limit(1);
  return readSettings('ai_prefs', row?.ai_prefs).speech_providers;
}

export async function readSpeechSetup(tx: Transaction): Promise<ProviderSetup[]> {
  const switches = await ownerSwitches(tx);
  const keys = await listSecrets(tx, SPEECH_PROVIDER_IDS.map(speechKeyKind));
  return SPEECH_PROVIDER_IDS.map((provider) => {
    const state = switches[provider];
    const region = 'region' in state ? state.region : null;
    const key = keys.find(({ kind }) => kind === speechKeyKind(provider));
    return {
      provider,
      enabled: state.enabled,
      region,
      key,
      usable: state.enabled && key !== undefined && (!needsRegion(provider) || region !== null),
    };
  });
}

/** For `hasDirect` of the registry (03-ai §3.1): the providers a chain of this tenant may name. */
export async function usableSpeechProviders(tx: Transaction): Promise<ReadonlySet<string>> {
  const setup = await readSpeechSetup(tx);
  return new Set(setup.filter(({ usable }) => usable).map(({ provider }) => provider));
}
