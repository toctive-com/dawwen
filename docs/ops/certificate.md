# Runbook: certificate failure

A TLS certificate of `dawwen.toctive.com` (or its `api.`, `sync.`, `s3.` hosts, or those of staging) did not renew,
or a host serves the wrong one ([02-architecture](../plan/02-architecture.md) §8.1, §9.1; alert
[CertificateExpiring](alerts.md#certificateexpiring) 14 days ahead; F0.6 edge cases).

> **Not yet verified on the server.** No Dawwen host has a certificate yet (O-INF-01). SPIKE-15 saw Coolify's proxy
> (Traefik v3.6) get a Let's Encrypt certificate over HTTP-01 for a DNS-only record without help.

Coolify's proxy keeps serving the current certificate while it retries, so there is time: until the expiry date nothing
breaks.

1. **Which host, and until when:**

   ```sh
   echo | openssl s_client -connect api.<host>:443 -servername api.<host> 2>/dev/null |
     openssl x509 -noout -issuer -enddate
   ```

2. **DNS.** Every app host must be a **DNS-only** record pointing at the server (Cloudflare: grey cloud, 02 §8.1). A
   proxied record (orange cloud) breaks HTTP-01 and the streams; SPIKE-15 found `dawwen.toctive.com` proxied. Check:
   `dig +short api.<host>` gives the server's address, not Cloudflare's.
3. **The challenge.** Port 80 must reach the proxy: the host firewall allows 22, 80 and 443 only (F0.6 AC 1). The
   proxy's log in Coolify (Servers → Proxy → Logs) names the failing domain and the reason (`acme`, `challenge`).
4. **The domain of the service.** Coolify → the resource → the service: its domain is set explicitly
   (`infra/coolify/<resource>.json`); without one Coolify invents a host under its own wildcard (SPIKE-15).
5. **Rate limits.** Let's Encrypt allows a few failed validations per hour per host. After a fix, wait an hour before
   retrying many times.
6. Fix, then restart the proxy from Coolify, which retries at once. A proxy restart drops every site of the host for a
   moment, other projects included: pick a quiet time. Check the date again (step 1) and with the uptime checker.
