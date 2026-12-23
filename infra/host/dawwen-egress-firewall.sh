#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# The host-firewall layer of 02-architecture §8.1.2 item 7, run by the owner on the Coolify server as root. CI never
# runs it, and nothing in the repository logs into the server (D-009).
#
# On Coolify every service of the stack also joins a network with a route to the internet, so `internal: true` does
# not stop egress (SPIKE-15). This script does: in the DOCKER-USER chain, which Docker consults for every forwarded
# packet, each container of the stack may reach private addresses (the other services, Docker's DNS) and nothing
# else, except egress-proxy, which applies the allow-list.
#
#   dawwen-egress-firewall.sh apply  <compose project> <prod|staging>   build the rules from the running containers
#   dawwen-egress-firewall.sh remove <prod|staging>                     take them away
#   dawwen-egress-firewall.sh verify <compose project>                  worker and api must fail to reach the internet
#
# The compose project is the uuid of the Coolify resource (the label com.docker.compose.project of its containers).
# Container addresses change when a container is recreated, so `apply` runs again after every deploy: the systemd timer
# of docs/ops/host.md does it every minute. Rules are IPv4; Docker gives the stack no IPv6 unless it is turned on.
#
# Not yet: postgres, objectstore and pgbackrest need the B2 endpoint once backups start (T0.6-06); until then they
# reach nothing outside, like every other service.
set -euo pipefail

# The ranges Docker gives its networks. Not link-local: 169.254.169.254 is the metadata service of many providers.
PRIVATE=(10.0.0.0/8 172.16.0.0/12 192.168.0.0/16)
# May reach the internet; it enforces infra/egress/allowlist.txt and the private-address rules itself.
OPEN_SERVICES=(egress-proxy)

usage() {
  sed -n '11,13p' "$0" >&2
  exit 2
}

chain_of() {
  case "$1" in
    prod) echo DAWWEN-PROD-EGRESS ;;
    staging) echo DAWWEN-STAGING-EGRESS ;;
    *) usage ;;
  esac
}

containers_of() {
  docker ps --quiet --filter "label=com.docker.compose.project=$1"
}

apply() {
  local project="$1" chain
  chain="$(chain_of "$2")"
  local ids
  ids="$(containers_of "$project")"
  if [ -z "$ids" ]; then
    echo "No running container has the compose project $project." >&2
    exit 1
  fi

  iptables -N "$chain" 2> /dev/null || true
  # Built in a new chain and swapped in, so there is no moment without rules.
  local next="${chain}-N"
  iptables -N "$next" 2> /dev/null || iptables -F "$next"
  iptables -A "$next" -m conntrack --ctstate RELATED,ESTABLISHED -j RETURN

  local id service address
  for id in $ids; do
    service="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$id")"
    for address in $(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$id"); do
      [ -n "$address" ] || continue
      if printf '%s\n' "${OPEN_SERVICES[@]}" | grep -qx "$service"; then
        iptables -A "$next" -s "$address" -j RETURN
        continue
      fi
      for range in "${PRIVATE[@]}"; do
        iptables -A "$next" -s "$address" -d "$range" -j RETURN
      done
      iptables -A "$next" -s "$address" -m limit --limit 6/min \
        -j LOG --log-prefix "dawwen-egress-drop $service: "
      iptables -A "$next" -s "$address" -j DROP
    done
  done

  # Point DOCKER-USER at the new chain, then drop the old one.
  iptables -I DOCKER-USER 1 -j "$next"
  while iptables -D DOCKER-USER -j "$chain" 2> /dev/null; do :; done
  iptables -F "$chain"
  iptables -X "$chain"
  iptables -E "$next" "$chain"
  echo "$chain: rules for $(wc -w <<< "$ids") containers of $project."
}

remove() {
  local chain
  chain="$(chain_of "$1")"
  while iptables -D DOCKER-USER -j "$chain" 2> /dev/null; do :; done
  iptables -F "$chain" 2> /dev/null || true
  iptables -X "$chain" 2> /dev/null || true
  echo "$chain: removed."
}

# Calls a URL from inside a running service with Node, which every Dawwen image has. Prints the status or "failed".
fetch_from() {
  local id="$1" url="$2" proxy="${3:-}"
  local script="fetch('$url', { signal: AbortSignal.timeout(8000) }).then((r) => console.log(r.status), () => console.log('failed'))"
  if [ -n "$proxy" ]; then
    docker exec --env "HTTPS_PROXY=$proxy" --env NODE_USE_ENV_PROXY=1 "$id" /nodejs/bin/node -e "$script"
  else
    docker exec --env HTTPS_PROXY= --env NODE_USE_ENV_PROXY=0 "$id" /nodejs/bin/node -e "$script"
  fi
}

verify() {
  local project="$1" failed=0 service id result
  for service in worker api; do
    id="$(docker ps --quiet --filter "label=com.docker.compose.project=$project" \
      --filter "label=com.docker.compose.service=$service" | head -n 1)"
    if [ -z "$id" ]; then
      echo "$service: not running" >&2
      failed=1
      continue
    fi
    result="$(fetch_from "$id" https://openrouter.ai/)"
    if [ "$result" = failed ]; then
      echo "$service: cannot reach the internet directly (right)"
    else
      echo "$service: reached the internet directly, status $result (WRONG)" >&2
      failed=1
    fi
    result="$(fetch_from "$id" https://openrouter.ai/ http://egress-proxy:3128)"
    if [ "$result" = failed ]; then
      echo "$service: cannot reach openrouter.ai through egress-proxy (WRONG)" >&2
      failed=1
    else
      echo "$service: reaches openrouter.ai through egress-proxy (right)"
    fi
  done
  return "$failed"
}

[ "$#" -ge 2 ] || usage
command="$1"
shift
case "$command" in
  apply) [ "$#" -eq 2 ] || usage; apply "$1" "$2" ;;
  remove) remove "$1" ;;
  verify) verify "$1" ;;
  *) usage ;;
esac
