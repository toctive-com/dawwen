#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# The host-firewall layer of 02-architecture §8.1.2 item 7, run by the owner on the Coolify server as root. CI never
# runs it, and nothing in the repository logs into the server (D-009).
#
# On Coolify every service of the stack also joins a network with a route to the internet, so `internal: true` does
# not stop egress (SPIKE-15). This script does: in the DOCKER-USER chain, which Docker consults for every forwarded
# packet, the stack may reach private addresses (the other services, Docker's DNS) and nothing else, except
# egress-proxy, which applies the allow-list.
#
#   dawwen-egress-firewall.sh apply  <compose project> <prod|staging>   build the rules from the running containers
#   dawwen-egress-firewall.sh watch  <compose project> <prod|staging>   apply, then again whenever a container starts
#   dawwen-egress-firewall.sh remove <prod|staging>                     take them away
#   dawwen-egress-firewall.sh verify <compose project>                  worker and api must fail to reach the internet
#
# The compose project is the uuid of the Coolify resource (the label com.docker.compose.project of its containers).
#
# Fails closed. The networks of the stack (its Compose networks and the network Coolify names after the resource) are
# closed as a whole subnet, so a container that a deploy creates on them has no way out before any rule names it;
# only egress-proxy, found by its address, is let through. A shared network the stack also joins (Coolify's
# `coolify`, if "connect to predefined network" is on) is closed address by address instead, and so a new container
# is open there until `watch` sees it start, a fraction of a second. Containers of other projects that Coolify
# attaches to the stack network (its proxy) keep their own way out. Rules are IPv4: `apply` refuses a stack network
# with IPv6.
#
# Not yet: postgres, objectstore and pgbackrest need the B2 endpoint once backups start (T0.6-06); until then they
# reach nothing outside, like every other service.
set -euo pipefail

# The ranges Docker gives its networks. Not link-local: 169.254.169.254 is the metadata service of many providers.
PRIVATE=(10.0.0.0/8 172.16.0.0/12 192.168.0.0/16)
# May reach the internet; it enforces infra/egress/allowlist.txt and the private-address rules itself.
OPEN_SERVICES=(egress-proxy)

usage() {
  sed -n '11,14p' "$0" >&2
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
  docker ps --quiet --no-trunc --filter "label=com.docker.compose.project=$1"
}

# Whether a network belongs to the stack alone: one of its Compose networks, or the one Coolify names after it.
own_network() {
  local project="$1" network="$2"
  [ "$network" = "$project" ] ||
    [ "$(docker network inspect --format '{{index .Labels "com.docker.compose.project"}}' "$network")" = "$project" ]
}

# Lets the private ranges through for a source (an address or a subnet), then logs and drops the rest.
close() {
  local chain="$1" source="$2" range prefix="dawwen-egress-drop $3: "
  for range in "${PRIVATE[@]}"; do
    iptables -A "$chain" -s "$source" -d "$range" -j RETURN
  done
  iptables -A "$chain" -s "$source" -m limit --limit 6/min -j LOG --log-prefix "${prefix:0:29}"
  iptables -A "$chain" -s "$source" -j DROP
}

apply() {
  local project="$1" chain
  chain="$(chain_of "$2")"
  local ids
  ids="$(containers_of "$project")"

  iptables -N "$chain" 2> /dev/null || true
  # Built in a new chain and swapped in, so there is no moment without rules.
  local next="${chain}-N"
  iptables -N "$next" 2> /dev/null || iptables -F "$next"
  iptables -A "$next" -m conntrack --ctstate RELATED,ESTABLISHED -j RETURN

  local id service entry network address open
  local -A own=() shared=()
  for id in $ids; do
    service="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$id")"
    open=no
    if grep -qx "$service" < <(printf '%s\n' "${OPEN_SERVICES[@]}"); then open=yes; fi
    for entry in $(docker inspect --format '{{range $name, $n := .NetworkSettings.Networks}}{{$name}}={{$n.IPAddress}} {{end}}' "$id"); do
      network="${entry%%=*}" address="${entry#*=}"
      if [ "$open" = yes ] && [ -n "$address" ]; then
        iptables -A "$next" -s "$address" -j RETURN
      fi
      if own_network "$project" "$network"; then
        own[$network]=1
      elif [ -n "$address" ] && [ "$open" = no ]; then
        shared[$address]="$service"
      fi
    done
  done

  # The networks stay closed while no container runs, so the first container of a deploy is closed too.
  for network in $(docker network ls --filter "label=com.docker.compose.project=$project" --format '{{.Name}}'); do
    own[$network]=1
  done
  if docker network inspect "$project" > /dev/null 2>&1; then own[$project]=1; fi

  local subnet foreign ip
  for network in "${!own[@]}"; do
    if [ "$(docker network inspect --format '{{.EnableIPv6}}' "$network")" = true ]; then
      echo "The network $network has IPv6, which these rules do not cover." >&2
      iptables -F "$next"
      iptables -X "$next"
      exit 1
    fi
    # Containers of other projects on the stack network (Coolify's proxy) keep their own way out.
    for entry in $(docker network inspect --format '{{range $id, $c := .Containers}}{{$id}}={{$c.IPv4Address}} {{end}}' "$network"); do
      foreign="${entry%%=*}" ip="${entry#*=}"
      if [ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$foreign")" != "$project" ]; then
        iptables -A "$next" -s "${ip%/*}" -j RETURN
      fi
    done
  done
  for address in "${!shared[@]}"; do
    close "$next" "$address" "${shared[$address]}"
  done
  for network in "${!own[@]}"; do
    for subnet in $(docker network inspect --format '{{range .IPAM.Config}}{{.Subnet}} {{end}}' "$network"); do
      if [[ "$subnet" == *.* ]]; then close "$next" "$subnet" "$network"; fi
    done
  done

  # Point DOCKER-USER at the new chain, then drop the old one.
  iptables -I DOCKER-USER 1 -j "$next"
  while iptables -D DOCKER-USER -j "$chain" 2> /dev/null; do :; done
  iptables -F "$chain"
  iptables -X "$chain"
  iptables -E "$next" "$chain"
  echo "$chain: ${#own[@]} networks and $(wc -w <<< "$ids") containers of $project."
}

# Applies again whenever a container starts or joins a network: a deploy is closed before its first request.
watch() {
  local project="$1" environment="$2"
  apply "$project" "$environment"
  docker events --filter type=container --filter event=start \
    --filter type=network --filter event=connect --format '{{.Action}}' |
    while read -r _; do apply "$project" "$environment"; done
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
  watch) [ "$#" -eq 2 ] || usage; watch "$1" "$2" ;;
  remove) remove "$1" ;;
  verify) verify "$1" ;;
  *) usage ;;
esac
