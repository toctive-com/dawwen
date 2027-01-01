# Stored secrets

Credentials of integrations, such as an OpenRouter key or a calendar token, are in the table `tenant_secrets`,
encrypted ([02-architecture](plan/02-architecture.md) §8.4). Every secret has its own random data key (AES-256-GCM),
and the master key encrypts only the data keys. A secret opens only in its own row, so a copy in another row or tenant
is useless.

## Use

```ts
const keys = new Keyring(env.DAWWEN_MASTER_KEY);
await db.withTenant(scope, (tx) => addSecret(tx, keys, { id, tenant_id, kind: 'smtp', value }));
const value = await db.withTenant(scope, (tx) => readSecret(tx, keys, id));
```

Never log, sync or return a value. The API shows only that a secret exists, and when it was set: not even its last
characters. The speech providers of Settings (F0.9: ElevenLabs, Azure, Google, Soniox) keep one key each, kind
`speech_key:<provider>`; the API reads it for the connection test, and the direct speech adapters read it for one call
through `createSpeechKeys` (T2.1-93). Secrets are not changed by commands,
because the history would keep them.

## The master key

`DAWWEN_MASTER_KEY` lists every version that stored rows or backups still need: `1:<key>` or `1:<key>,2:<key>`. The
highest version encrypts. Make a key with `openssl rand -base64 32`. Without its keys, the stored secrets are lost, so
keep every version in the owner's password manager and in a second, offline place.

### Change it

1. Save the new key in both places.
2. Add it with the next version, keep the old one, and restart all services that use it.
3. Set `DATABASE_OWNER_URL` and `DAWWEN_MASTER_KEY` with `read -rs` and `export`, so that they do not stay in the
   history of the shell. Then run `pnpm secrets:rotate`. It changes every secret and opens each one to prove that the
   new key works. It can be stopped and repeated at any time. A damaged secret stops it and is named: enter that one
   again, or delete it, then repeat.
4. Remove the old version from the services and from both safe places only when no backup from before step 3 is left.

If a master key was stolen, also replace the secrets themselves at their providers.
