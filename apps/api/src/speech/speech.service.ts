// SPDX-License-Identifier: AGPL-3.0-only
// The direct speech providers of a tenant (F0.9 "Speech providers", T0.9-09). Keys are write-only: stored encrypted in
// `tenant_secrets`, opened only for the connection test, and never returned, logged or synced.
import { needsRegion, type SpeechProviderId, speechKeyKind, testSpeechProvider } from '@dawwen/ai';
import { type DeviceSession, setSpeechProvider } from '@dawwen/core';
import {
  addSecret,
  type Database,
  deleteSecret,
  type Keyring,
  readSecret,
  replaceSecret,
  runCommand,
  type Transaction,
} from '@dawwen/db';
import type { z } from 'zod';
import { asOwner } from '../ai-config/owner.js';
import { recordEvent } from '../auth/audit.js';
import { ApiError } from '../problem/api-error.js';
import { type ProviderSetup, readSpeechSetup } from './setup.js';
import type { SpeechProviderDto, SpeechTestDto } from './speech.dto.js';

export interface SpeechOptions {
  /** From `DAWWEN_MASTER_KEY`. Without it no key can be stored, opened or tested: those routes answer 503. */
  keyring?: Keyring | undefined;
  /** Default: the global fetch, through the egress proxy in production. Tests give a fake: never a real provider. */
  fetch?: typeof fetch | undefined;
}

interface Dependencies extends SpeechOptions {
  clock: () => Date;
  newId: () => string;
}

type View = z.infer<(typeof SpeechProviderDto)['schema']>;
type TestView = z.infer<(typeof SpeechTestDto)['schema']>;

const viewOf = ({ provider, enabled, region, key, usable }: ProviderSetup): View => ({
  provider,
  enabled,
  needs_region: needsRegion(provider),
  region,
  key: {
    set: key !== undefined,
    set_at: key ? (key.rotated_at ?? key.created_at).toISOString() : null,
  },
  usable,
});

export class SpeechService {
  constructor(
    private readonly db: Database,
    private readonly options: Dependencies,
  ) {}

  list(session: DeviceSession) {
    return asOwner(this.db, session, async (tx) => ({
      can_store_keys: this.options.keyring !== undefined,
      providers: (await readSpeechSetup(tx)).map(viewOf),
    }));
  }

  /** Turns a provider on or off, and sets the region of Azure. A provider without a key may be on: it is not usable. */
  change(
    session: DeviceSession,
    provider: SpeechProviderId,
    { enabled, region }: { enabled: boolean; region?: string | null | undefined },
  ): Promise<View> {
    if (region !== undefined && !needsRegion(provider)) {
      throw new ApiError('E_INVALID_REQUEST', { fields: ['region'] });
    }
    return asOwner(this.db, session, async (tx) => {
      const { tenantId, userId, deviceId } = session;
      const now = this.options.clock();
      await runCommand(
        tx,
        setSpeechProvider,
        provider === 'azure' ? { provider, enabled, region } : { provider, enabled },
        {
          session: { tenantId, userId },
          origin: {
            source: 'ui',
            actor: { kind: 'user', user_id: userId, device_id: deviceId },
            ref: { provider },
          },
          now,
          newId: this.options.newId,
        },
      );
      await this.audit(tx, session, now, { provider, change: enabled ? 'enabled' : 'disabled' });
      return this.view(tx, provider);
    });
  }

  /** Stores a new key, or replaces the one there is. Answers with the provider: never with the key. */
  setKey(session: DeviceSession, provider: SpeechProviderId, key: string): Promise<View> {
    const keyring = this.keyring();
    return asOwner(this.db, session, async (tx) => {
      const now = this.options.clock();
      const stored = await this.stored(tx, provider);
      if (stored) {
        await replaceSecret(tx, keyring, { id: stored.id, value: key, now });
      } else {
        await addSecret(tx, keyring, {
          id: this.options.newId(),
          tenant_id: session.tenantId,
          kind: speechKeyKind(provider),
          value: key,
        });
      }
      await this.audit(tx, session, now, {
        provider,
        change: stored ? 'key_replaced' : 'key_set',
      });
      return this.view(tx, provider);
    });
  }

  removeKey(session: DeviceSession, provider: SpeechProviderId): Promise<View> {
    return asOwner(this.db, session, async (tx) => {
      const stored = await this.stored(tx, provider);
      if (stored) {
        await deleteSecret(tx, stored.id);
        await this.audit(tx, session, this.options.clock(), { provider, change: 'key_removed' });
      }
      return this.view(tx, provider);
    });
  }

  /**
   * Reads a 3-second Arabic sentence aloud with the provider and transcribes it back (F0.9). The transaction ends before
   * the call, so no connection waits on the network; the key lives only in this call.
   */
  async test(session: DeviceSession, provider: SpeechProviderId): Promise<TestView> {
    const keyring = this.keyring();
    const { key, region } = await asOwner(this.db, session, async (tx) => {
      const setup = await this.setupOf(tx, provider);
      if (!setup.key) throw new ApiError('E_INVALID_REQUEST', { fields: ['key'] });
      if (needsRegion(provider) && setup.region === null) {
        throw new ApiError('E_INVALID_REQUEST', { fields: ['region'] });
      }
      return { key: await readSecret(tx, keyring, setup.key.id), region: setup.region };
    });
    if (key === undefined) throw new ApiError('E_INVALID_REQUEST', { fields: ['key'] });
    const result = await testSpeechProvider({
      provider,
      key,
      region,
      ...(this.options.fetch && { fetch: this.options.fetch }),
    });
    return result.ok
      ? { ok: true, heard: result.heard, reason: null, step: null, latency_ms: result.latencyMs }
      : {
          ok: false,
          heard: null,
          reason: result.reason,
          step: result.step,
          latency_ms: result.latencyMs,
        };
  }

  private keyring(): Keyring {
    // A key could be stored but never opened again: refuse before anything is written.
    if (!this.options.keyring) throw new ApiError('E_UNAVAILABLE');
    return this.options.keyring;
  }

  private async setupOf(tx: Transaction, provider: SpeechProviderId): Promise<ProviderSetup> {
    const setup = (await readSpeechSetup(tx)).find((one) => one.provider === provider);
    if (!setup) throw new ApiError('E_NOT_FOUND');
    return setup;
  }

  private async stored(tx: Transaction, provider: SpeechProviderId) {
    return (await this.setupOf(tx, provider)).key;
  }

  private async view(tx: Transaction, provider: SpeechProviderId): Promise<View> {
    return viewOf(await this.setupOf(tx, provider));
  }

  /** `settings.ai_config_changed` with the provider and what changed: ids and codes, never the key (02 §2.2). */
  private audit(
    tx: Transaction,
    { tenantId, userId, deviceId }: DeviceSession,
    at: Date,
    detail: { provider: SpeechProviderId; change: string },
  ) {
    return recordEvent(tx, tenantId, at, {
      kind: 'settings.ai_config_changed',
      outcome: 'success',
      userId,
      deviceId,
      detail: { area: 'speech_provider', ...detail },
    });
  }
}
