# SPIKE-03: sign-in library

**Question.** Can Better Auth keep users inside tenants and follow the sign-in rules of F0.4, or do we write the session
module ourselves with `@simplewebauthn/server` (02-architecture §4.2)?

**Result: no-go for Better Auth.** Use `@simplewebauthn/server` for passkeys, `jose` for tokens and our own module for
links, codes and sessions (T0.4-04, T0.4-05).

## Better Auth 1.7.30

Run on 2026-12-19 with its magic-link and email-code plugins: first on its memory adapter, then with its Drizzle adapter on
our tables, connected as `dawwen_auth`.

| F0.4 needs | What happened |
|---|---|
| The same email in two tenants is two users | The link that tenant B asked for signed in the user of tenant A. It looks users up by email alone, and extra fields are not part of that query. |
| Sign-in through row-level security | Our seeded user was not found, and creating a session failed: the library does not set the tenant or the lookup key of a transaction. |
| A bare GET changes nothing (AC 12) | One GET on the link consumed it and created a session. |
| One active link per email | The older of two links still signed in. |
| One row for the link and its code | They are separate features with separate rows, and their `value` column does not exist in our table. |
| A code works only where it was requested (AC 7) | A code was accepted from a client that had not asked for it. |
| Refresh tokens are hashed, rotated, and reuse is noticed (AC 2) | `session.token` is stored as it is sent, and there is no rotation. |

An unknown email did get the same answer as a known one without a mail (AC 5).

Each gap could be closed with custom hooks, a custom adapter and our own routes. What would remain of the library is the
passkey plugin, which itself uses `@simplewebauthn/server`.

## `@simplewebauthn/server` 14.1.0

RP ID `dawwen.toctive.com`, resident key and user verification required.

| Case | Result |
|---|---|
| Register and sign in without an email, in Chrome with its virtual authenticator | accepted |
| Origin of iOS (the web origin), counter that stays 0 | accepted |
| Origin of Android, `android:apk-key-hash:…` of our signing key | accepted |
| Android app signed with another key, sibling `*.toctive.com` site, other RP ID | refused |
| Answer to another challenge, counter that went back, no user verification | refused |

The iOS and Android rows used a software authenticator that signs what those systems send.

## What follows

- **Public keys can be large.** Chrome created a key of 1,322 bytes, because the library now offers post-quantum algorithms
  first. `auth_passkeys.public_key` is `bytea` without a limit, so it fits. Test old devices with T0.4-05.
- **Check the audience exactly.** `jose` accepts a token for `["api", "powersync"]` when asked for `api`. The API must
  compare `aud` with the text `api` (T0.4-04, AC 10).
- **Errors of the library contain the challenge and the origin.** Return our own error code and do not log the message.
- **Signing in before the tenant is known** needs only the lookups that exist: a passkey by credential id, a link by token
  hash. A code is checked in the system tenant by email, together with the nonce.
- **Desktop in M0 needs no deep link.** The user types the code in the app that asked for it.
- **API client:** `openapi-typescript` 7.13.0 made types from the OpenAPI 3.1 document of our Nest 12 app (`nestjs-zod`
  5.6.0). T0.1-20 builds on that.

## Not tested

- Better Auth mounted on Nest, and its passkey, OAuth and Expo parts. The rows above already decide against it.
- Passkeys in Safari and Firefox.
- Passkeys on real iOS and Android devices. They need the domain files, signed builds and an app library
  (candidate: `react-native-passkeys`): T0.4-05.
- Google and Apple sign-in in the system browser, and the return to the desktop app through `dawwen://`. They need the
  accounts and are M1: T0.4-06. They do not affect this decision.
