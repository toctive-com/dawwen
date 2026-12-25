# Checklist: upgrade Coolify

Coolify runs the proxy, keeps the variables and secrets, and deploys through its API, so an upgrade can change what
Dawwen relies on ([02-architecture](../plan/02-architecture.md) §8, F0.6 edge cases). SPIKE-15 checked that behaviour on
Coolify v4.7.13; check it again after every major or minor upgrade.

> **Not yet verified on the server.** No Dawwen environment runs on Coolify yet (O-INF-01, on hold). The Coolify server
> also runs other projects of the owner: the upgrade is the owner's decision and touches them too.

## Before

- [ ] Read the release notes from the running version up to the new one: the API (`/api/v1/deploy`, `/services`,
      `envs`), the proxy (Traefik version, labels), Docker Compose handling, environment variables, token scopes.
- [ ] Coolify's own backup ran today (Settings → Backup). It holds the variables of every resource; it is not the
      canonical copy of the secrets, the password manager is ([secrets.md](secrets.md)).
- [ ] No Dawwen deploy is running, and none starts during the upgrade: pause the deploy workflow (disable `deploy.yml`
      in GitHub, T0.7-05) so it cannot overlap ([deploy.md](deploy.md#rules)).
- [ ] Write down the running `DAWWEN_IMAGE_TAG` of each environment.

## Upgrade

- [ ] Upgrade from the Coolify dashboard. If it asks to restart the proxy, every site of the host drops for a moment.

## After

Each item is a finding of SPIKE-15 that Dawwen depends on:

- [ ] Every Dawwen service is `running:healthy` ([deploy.md](deploy.md), `status`), and `/healthz` answers.
- [ ] A deploy of the running version on **staging** passes the health gate: `POST /api/v1/deploy` still works, and
      `depends_on: service_completed_successfully` still holds (`migrate` exits before `api` starts).
- [ ] The API tokens still work, and the staging token still gets 403/404 from production
      ([secrets.md](secrets.md#coolify-api-tokens)). Rotate them anyway: tokens are rotated after every upgrade.
- [ ] The limits reach the containers: `docker inspect --format '{{.HostConfig.OomScoreAdj}} {{.HostConfig.PidsLimit}}
      {{.HostConfig.MemoryReservation}}' <container>` matches the Compose file ([host.md](host.md#container-limits)).
- [ ] Streams pass unbuffered: a sync stays live, and an SSE route answers its first event within 300 ms (F0.6 AC 3).
- [ ] The egress firewall still holds: `dawwen-egress-firewall.sh verify <uuid>` ([host.md](host.md#egress-firewall)).
      Coolify may name its networks differently after an upgrade.
- [ ] Certificates are still served for every app host ([certificate.md](certificate.md)).
- [ ] Profiles still apply: `whatsapp-bridge` is not started unless the bridge is on.
- [ ] Re-enable the deploy workflow.
- [ ] Note the version and the results in [host.md](host.md) (T0.6-13 keeps the record).

If an item fails, roll the services back to the written-down version ([deploy.md](deploy.md#roll-back)) where that
helps, and report the change in SPIKE-15's findings before relying on it.
