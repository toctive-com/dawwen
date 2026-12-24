# Runbook: security alerts

The worker reads `security_events` every minute and sends these alerts by email, and by push once the push channel
exists (F4.3). The rows and thresholds are in `infra/alerts/security.yaml` (06-quality §8.3). Each alert names the kind,
the time, the device (the first 8 characters of its id) and a short fingerprint of the network (the first 8 hex digits
of the keyed `ip_hash`: the same network gives the same fingerprint; the place cannot be read from it).

Alerts of a tenant go to its owner. Alerts of the system tenant (failures before a tenant is known) and of synthetic
tenants (the probe) go to the operator, `ALERT_EMAIL` of the worker. After an alert, the same kind of the same device
is quiet for an hour; later events count as `repeats` of that alert in the table `security_alerts`. See
[Observability](observability.md#security-alerts) for the delivery limits.

The first step is the same everywhere: open Settings → Account & devices → Security activity (the devices screen of
T0.4-09) and look at what happened around that time.

## Token reuse

`auth.refresh_reuse_revoked`, or `device.capture_credential_revoked` with `reason: reuse`: a token or capture
credential that had already been replaced was used again. Someone may have copied it. The server already signed that
device out (02-architecture §4.2).

1. Was the device just restored from a backup, or did its app crash during a refresh? Then sign in again on it.
2. Otherwise revoke the device, then "sign out everywhere" and sign in again on the devices you hold.
3. Check `auth.new_device_sign_in` and the grants of the same hours.

## Probe credential misuse

`device.probe_credential_rejected`: the probe credential of a synthetic tenant was refused, because of a route outside
its allow-list, a tenant that is not synthetic, or a rotated, expired or disabled credential (06-quality §2.7.1). The
`detail` of the event has the reason and the route.

1. `rotated` or `expired` right after a rotation: an old copy still runs. Update the probe's secret.
2. `route` or `not_synthetic`: the credential is used for something it was not made for. Rotate it at once
   (`pnpm dawwen admin:probe-credential --tenant <id>`, docs/ops/owner-bootstrap.md) and find where the old one is.

## New grant

A new way into the account or its data: a passkey, a linked sign-in, a changed email, a capture or probe credential, a
WhatsApp bridge or number, an email inbox, a calendar account.

1. Did you do this just now? Then nothing to do.
2. Otherwise: revoke the device that did it, remove the new grant in Settings, sign out everywhere, and check the email
   address of the account.

## Sign-in failures

At least 5 failed sign-ins, magic-link codes or step-up confirmations within 15 minutes for one account (20 for the
system tenant, where requests for unknown addresses land). Someone may be guessing.

1. Codes lock by themselves after repeated failures (F0.4). Nobody gets in without the link or the code from the mail.
2. If you did not try to sign in: check that the mailbox of the account is safe (its password, its sessions). The
   mailbox is the key to the account.

## Rejected inbound

WhatsApp webhooks with a bad signature or the wrong channel, rejected button payloads, or suspicious email to the
capture inbox: 10 within 10 minutes, or the first one after 7 quiet days.

1. A burst right after a deploy or a key rotation: the webhook secret or the channel id is out of step. Compare the
   settings of the channel with the provider's.
2. Otherwise someone sends forged requests. They were rejected; rotate the webhook secret or the inbox address if it
   goes on.

## Rate limit

At least 50 requests refused by the rate limit within 10 minutes for one tenant.

1. A client in a loop (a device retrying an upload) shows one device id in the security activity: update or sign out
   that device.
2. Many addresses at once: a scan. The limits held; nothing else to do unless it goes on for hours.
