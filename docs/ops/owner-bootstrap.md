# Runbook: create the owner's account

Dawwen has no sign-up page in production: `DAWWEN_SIGNUP_MODE` is `closed`, and the API refuses to start with any
other value there. The owner's tenant and user are created once, from the command line, with the same environment as
the API. Background: [Sign-in and tenant isolation](../auth.md).

## Before you start

- The database is migrated, and the API starts and answers `/healthz`.
- Mail works in this environment (`RESEND_API_KEY`; in development the API prints each mail in its terminal), because
  signing in needs the mail.
- You know the owner's email address, language (`ar` or `en`) and time zone (an IANA name such as `Africa/Cairo`).

## Create the account

In a checkout, with `apps/api/.env`:

```sh
pnpm dawwen admin:bootstrap --email owner@example.com --locale ar --timezone Africa/Cairo
```

On a server, run the same command in the API image, with the API's environment. The image starts Node, so the command
is the script and its arguments:

```sh
docker run --rm --env-file <the API's env file> <api image> dist/cli.js admin:bootstrap \
  --email owner@example.com --locale ar --timezone Africa/Cairo
```

The command connects as `dawwen_auth` (`AUTH_DATABASE_URL`). It prints one of:

- `Created tenant <id> with owner <id>. Sign in with <email>.` It created the tenant, the owner and the owner's
  settings in one transaction.
- `<email> already has an account (tenant <id>). Nothing changed.` Running it again is safe.
- A usage message, with exit code 2, when an option is missing or not valid. Nothing changed.

There is no option for the form of address. The owner is asked once in onboarding ([D-101](../plan/00-decisions.md));
until then texts use neutral phrasing.

## Sign in

1. Open the app and enter the same email. A mail arrives with a link and a 6-digit code, valid for 15 minutes.
2. Open the link, or type the code on the device that asked for it.
3. The first device of the account alerts nobody. Each later device sends a "not you? revoke" push to the devices
   already signed in (once the push channel exists, F4.3) and is listed in `security_events` as
   `auth.new_device_sign_in`.

## Other admin commands

| Command | Use |
| --- | --- |
| `admin:invite --email <address> [--days 1-14]` | Only with `DAWWEN_SIGNUP_MODE=invite` (never in production): prints an invite for that email. Needs `AUTH_HASH_KEY`, the same as the API's. |
| `admin:probe-credential --tenant <id>` | Issues or rotates the machine credential of a synthetic tenant and prints it once. See [the API guide](../api.md#probe-credential). |

## If something goes wrong

- **No mail arrives.** In development, look in the API's terminal. Otherwise check the mail provider's log for the
  address. Asking again ends the previous link; 5 requests an hour per email are allowed.
- **The wrong email.** The email is the sign-in: create the right account with a new bootstrap. The first tenant stays
  until account deletion exists (F0.10); it has no data. The language and time zone are user settings, changed later in
  the app.
- **The command fails on the environment.** It reads the same variables as the API and checks them the same way; the
  error names the missing one.
