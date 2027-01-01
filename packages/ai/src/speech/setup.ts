// SPDX-License-Identifier: AGPL-3.0-only
// What is set up of the direct speech providers of a tenant (F0.9, T0.9-09): the owner's switches in `ai_prefs` and
// whether a key is in `tenant_secrets`. The API shows it (never the key); the direct adapters (T2.1-93) open the key
// through `createSpeechKeys`, in the tenant of the call, for that one call.
import { readSettings } from '@dawwen/core';
import {
  type Database,
  type Keyring,
  listSecrets,
  readSecret,
  schema,
  SecretError,
  type SecretInfo,
  type Transaction,
} from '@dawwen/db';
import { eq } from 'drizzle-orm';
import {
  needsRegion,
  SPEECH_PROVIDER_IDS,
  type SpeechProviderId,
  speechKeyKind,
} from './providers.js';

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

/** The opened key of a provider, for one call. Never logged, never in an error or a usage row. */
export interface SpeechKey {
  key: string;
  /** Azure only. */
  region: string | null;
}

/**
 * The key of a direct provider in a tenant. Undefined: the provider is off, has no key, lacks its region, or the key
 * cannot be opened (stored under a master key that is gone). The adapter then fails with `E_AI_NO_PROVIDER`, so the
 * stage moves on to the next adapter of the chain.
 */
export type SpeechKeys = (
  tenantId: string,
  provider: SpeechProviderId,
) => Promise<SpeechKey | undefined>;

/** Reads the key from `tenant_secrets` in the tenant's own transaction (03-ai §3.6: per-tenant keys). */
export function createSpeechKeys(db: Database, keyring: Keyring): SpeechKeys {
  return (tenantId, provider) =>
    db.withTenant({ tenantId }, async (tx) => {
      const setup = (await readSpeechSetup(tx)).find((one) => one.provider === provider);
      if (!setup?.usable || !setup.key) return undefined;
      try {
        const key = await readSecret(tx, keyring, setup.key.id);
        return key === undefined ? undefined : { key, region: setup.region };
      } catch (error) {
        // A key that cannot be opened is a provider that is not set up; the owner enters it again (F0.9).
        if (error instanceof SecretError) return undefined;
        throw error;
      }
    });
}
