#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# The encrypted data volume of 02-architecture §9.1 (T0.6-19), run by the owner on the Coolify server as root. CI never
# runs it, and nothing in the repository logs into the server (D-009). docs/ops/host.md and docs/ops/luks-unlock.md.
#
#   dawwen-luks.sh create <prod|staging> <size> [<file or device>]   make the volume and mount it at /srv/dawwen/<env>
#   dawwen-luks.sh open   <prod|staging>                             unlock and mount it, after a reboot
#   dawwen-luks.sh close  <prod|staging>                             unmount and lock it
#   dawwen-luks.sh status <prod|staging>                             exit 0 only when it is unlocked and mounted
#
# The volume is a LUKS2 file container (/var/lib/dawwen/<env>.luks by default) or an attached block device. The
# passphrase is typed on the terminal and stored nowhere on the server, so the volume stays locked after a reboot.
#
# `create` takes the data directories that already exist under /srv/dawwen/<env> with it: it copies them, owners and
# modes kept, onto the new volume and moves the plain directory aside. The stack must be stopped for that.
#
# The start guard: while the volume is locked, /srv/dawwen/<env> is an empty directory with the immutable flag, so
# nothing, Docker and Coolify included, can create a directory in it. Every stateful bind mount of the Compose file has
# `create_host_path: false`, so postgres, objectstore, worker and the sandboxes fail to start instead of writing plain
# files onto the host's disk (F0.6 AC 6).
#
# Project quotas keep one directory from filling the volume (02 §8.1, §8.2): OBJECTS_QUOTA, WAL_SPOOL_QUOTA and
# MEDIA_SPOOL_QUOTA, sizes such as 10G, read by `create`.
set -euo pipefail

DATA=/srv/dawwen
CONF=/etc/dawwen
# 256 MiB for Argon2id instead of up to 1 GiB: the host is short of memory, and unlocking happens with the stack down.
PBKDF_MEMORY_KIB=262144
# Project-quota ids. The names are directories under the root of the volume.
declare -A QUOTA_IDS=([objects]=1001 [pgbackrest-spool]=1002 [media-spool]=1003)

usage() {
  sed -n '6,9p' "$0" >&2
  exit 2
}

die() {
  echo "dawwen-luks: $*" >&2
  exit 1
}

env_of() {
  case "${1:-}" in
    prod | staging) echo "$1" ;;
    *) usage ;;
  esac
}

mapper_of() { echo "dawwen-$1"; }

root_of() { echo "$DATA/$1"; }

need() {
  local tool
  for tool in "$@"; do
    command -v "$tool" >/dev/null || die "$tool is missing (apt-get install cryptsetup e2fsprogs quota)"
  done
}

# Bytes of a size such as 10G.
bytes_of() {
  numfmt --from=iec "$1" 2>/dev/null || die "not a size: $1"
}

# The containers, running or not, that mount something from under a directory.
containers_using() {
  local dir="$1" id
  for id in $(docker ps --all --quiet); do
    docker inspect --format '{{.Name}} {{.State.Running}}{{range .Mounts}} {{.Source}}{{end}}' "$id"
  done | awk -v dir="$dir" '{ for (i = 3; i <= NF; i++) if ($i == dir || index($i, dir "/") == 1) { print $1, $2; break } }'
}

refuse_if_running() {
  local dir="$1" running
  running="$(containers_using "$dir" | awk '$2 == "true" { print $1 }')"
  [ -z "$running" ] || die "stop the stack first; these containers use $dir:
$running"
}

# The layout of docs/ops/host.md#data-directories. install -d sets owner and mode on directories that exist too.
make_layout() {
  local root="$1" lane
  install -d -o 999 -g 999 -m 0700 "$root/postgres" "$root/pgbackrest-spool"
  install -d -o 1000 -g 1000 -m 0700 "$root/objects" "$root/objects/meta" "$root/objects/data"
  # One-way spool (docs/sandbox.md): the worker (65532) writes in/, the sandboxes (65533, group 65532) write out/.
  install -d -o 65532 -g 65532 -m 0750 "$root/media-spool"
  for lane in short long; do
    install -d -o 65532 -g 65532 -m 0750 "$root/media-spool/$lane" "$root/media-spool/$lane/in"
    install -d -o 65533 -g 65532 -m 2770 "$root/media-spool/$lane/out"
  done
}

set_quotas() {
  local mount="$1" dir id size
  for dir in "${!QUOTA_IDS[@]}"; do
    id="${QUOTA_IDS[$dir]}"
    case "$dir" in
      objects) size="$OBJECTS_QUOTA" ;;
      pgbackrest-spool) size="$WAL_SPOOL_QUOTA" ;;
      media-spool) size="$MEDIA_SPOOL_QUOTA" ;;
    esac
    # +P: what is created below inherits the project, so the quota covers files written later.
    chattr -R -p "$id" +P "$mount/$dir"
    setquota -P "$id" 0 $(($(bytes_of "$size") / 1024)) 0 0 "$mount"
  done
}

mount_volume() {
  local env="$1" target="$2"
  mount -o prjquota,nodev,nosuid "/dev/mapper/$(mapper_of "$env")" "$target"
}

# What a create that stops half-way has done, undone in reverse so that it can run again and the plain data is back
# where it was. Set step by step in create().
UNDO_MOUNT="" UNDO_MAPPER="" UNDO_FILE="" UNDO_ROOT="" UNDO_PLAIN=""
undo_create() {
  local status=$?
  [ "$status" != 0 ] || return 0
  echo "dawwen-luks: create stopped; undoing it" >&2
  if [ -n "$UNDO_ROOT" ]; then
    umount "$UNDO_ROOT" 2>/dev/null || true
    chattr -i "$UNDO_ROOT" 2>/dev/null || true
    if [ -n "$UNDO_PLAIN" ] && [ -d "$UNDO_PLAIN" ]; then
      rmdir "$UNDO_ROOT" 2>/dev/null || true
      mv "$UNDO_PLAIN" "$UNDO_ROOT"
    fi
  fi
  if [ -n "$UNDO_MOUNT" ]; then
    umount "$UNDO_MOUNT" 2>/dev/null || true
    rmdir "$UNDO_MOUNT" 2>/dev/null || true
  fi
  [ -z "$UNDO_MAPPER" ] || cryptsetup close "$UNDO_MAPPER" 2>/dev/null || true
  [ -z "$UNDO_FILE" ] || rm -f "$UNDO_FILE"
  rm -f "$CONF/luks-${UNDO_ENV:-}.env"
  exit "$status"
}

create() {
  local env size container root mapper fresh=true plain="" staging_mount header
  env="$(env_of "${1:-}")"
  size="${2:-}"
  [ -n "$size" ] || usage
  container="${3:-/var/lib/dawwen/$env.luks}"
  root="$(root_of "$env")"
  mapper="$(mapper_of "$env")"
  : "${OBJECTS_QUOTA:?set OBJECTS_QUOTA, for example 20G}" "${WAL_SPOOL_QUOTA:=10G}" "${MEDIA_SPOOL_QUOTA:=10G}"

  [ "$(id -u)" = 0 ] || die "run as root"
  need cryptsetup mkfs.ext4 setquota chattr numfmt findmnt docker
  [ ! -e "$CONF/luks-$env.env" ] || die "$CONF/luks-$env.env exists: the volume of $env was created already"
  [ ! -e "/dev/mapper/$mapper" ] || die "/dev/mapper/$mapper is open already"
  ! findmnt --mountpoint "$root" >/dev/null || die "$root is a mount point already"
  local total=0 dir
  for dir in OBJECTS_QUOTA WAL_SPOOL_QUOTA MEDIA_SPOOL_QUOTA; do
    total=$((total + $(bytes_of "${!dir}")))
  done
  [ "$total" -lt "$(bytes_of "$size")" ] ||
    die "the quotas ($(numfmt --to=iec "$total")) leave no room for postgres in $size"

  if [ -b "$container" ]; then
    fresh=false
  else
    [ ! -e "$container" ] || die "$container exists"
    install -d -m 0700 "$(dirname "$container")"
    local free
    free="$(df --output=avail -B1 "$(dirname "$container")" | tail -1)"
    [ "$free" -gt $(($(bytes_of "$size") + $(bytes_of 2G))) ] ||
      die "$(dirname "$container") has $(numfmt --to=iec "$free") free; $size and 2G to spare are needed"
  fi

  if [ -d "$root" ] && [ -n "$(ls -A "$root")" ]; then
    plain="$root.plain-$(date +%Y%m%d%H%M%S)"
    refuse_if_running "$root"
    [ "$(du -sb "$root" | cut -f1)" -lt $(($(bytes_of "$size") * 8 / 10)) ] ||
      die "the data in $root takes more than 80 % of $size"
  fi

  UNDO_ENV="$env"
  trap undo_create EXIT
  echo "== The LUKS2 volume of $env at $container. Type the new passphrase of the password manager entry 'Dawwen $env: LUKS'."
  if $fresh; then
    UNDO_FILE="$container"
    fallocate -l "$size" "$container"
    chmod 0600 "$container"
    cryptsetup luksFormat --batch-mode --verify-passphrase --type luks2 --pbkdf argon2id \
      --pbkdf-memory "$PBKDF_MEMORY_KIB" --label "dawwen-$env" "$container"
  else
    # A device may hold something: cryptsetup asks for YES before it overwrites.
    cryptsetup luksFormat --verify-passphrase --type luks2 --pbkdf argon2id \
      --pbkdf-memory "$PBKDF_MEMORY_KIB" --label "dawwen-$env" "$container"
  fi
  echo "== Unlock it once to build the file system."
  cryptsetup open "$container" "$mapper"
  UNDO_MAPPER="$mapper"
  mkfs.ext4 -q -L "dawwen-$env" -O quota,project -m 0 "/dev/mapper/$mapper"

  staging_mount="$(mktemp -d /run/dawwen-luks.XXXXXX)"
  UNDO_MOUNT="$staging_mount"
  mount_volume "$env" "$staging_mount"
  if [ -n "$plain" ]; then
    echo "== Copying $root onto the volume."
    cp -a "$root/." "$staging_mount/"
  fi
  make_layout "$staging_mount"
  set_quotas "$staging_mount"
  umount "$staging_mount"
  rmdir "$staging_mount"
  UNDO_MOUNT=""

  UNDO_ROOT="$root"
  if [ -n "$plain" ]; then
    mv "$root" "$plain"
    UNDO_PLAIN="$plain"
  fi
  install -d -o root -g root -m 0755 "$root"
  # The start guard: the empty mount point takes no new directory while the volume is locked.
  chattr +i "$root"
  mount_volume "$env" "$root"

  install -d -m 0700 "$CONF"
  printf 'CONTAINER=%s\n' "$container" >"$CONF/luks-$env.env"
  header="/root/dawwen-$env-luks-header.img"
  rm -f "$header"
  (umask 077 && cryptsetup luksHeaderBackup "$container" --header-backup-file "$header")
  trap - EXIT

  echo
  echo "Done: $root is the unlocked volume $mapper."
  echo "- Copy $header off the server (docs/ops/luks-unlock.md#if-it-does-not-open), then: shred -u $header"
  if [ -n "$plain" ]; then
    echo "- The plain data is in $plain. Start the stack, check it, then delete it: rm -rf $plain"
    echo "  The blocks it used stay readable on the host's disk until they are overwritten."
  fi
  status "$env"
}

open_volume() {
  local env root mapper CONTAINER
  env="$(env_of "${1:-}")"
  root="$(root_of "$env")"
  mapper="$(mapper_of "$env")"
  [ "$(id -u)" = 0 ] || die "run as root"
  [ -r "$CONF/luks-$env.env" ] || die "$CONF/luks-$env.env is missing: create the volume first"
  # shellcheck source=/dev/null
  . "$CONF/luks-$env.env"
  if [ ! -e "/dev/mapper/$mapper" ]; then
    cryptsetup open "$CONTAINER" "$mapper"
  fi
  if ! findmnt --mountpoint "$root" >/dev/null; then
    # Report only: repair (e2fsck without -n) after a backup is known good (docs/ops/restore.md).
    e2fsck -n "/dev/mapper/$mapper" >/dev/null ||
      die "e2fsck -n /dev/mapper/$mapper found errors; the volume is unlocked but not mounted"
    mount_volume "$env" "$root"
  fi
  status "$env"
}

close_volume() {
  local env root mapper
  env="$(env_of "${1:-}")"
  root="$(root_of "$env")"
  mapper="$(mapper_of "$env")"
  [ "$(id -u)" = 0 ] || die "run as root"
  refuse_if_running "$root"
  if findmnt --mountpoint "$root" >/dev/null; then
    umount "$root"
  fi
  if [ -e "/dev/mapper/$mapper" ]; then
    cryptsetup close "$mapper"
  fi
  status "$env" || true
}

status() {
  local env root mapper
  env="$(env_of "${1:-}")"
  root="$(root_of "$env")"
  mapper="$(mapper_of "$env")"
  if [ "$(findmnt -n -o SOURCE --mountpoint "$root" 2>/dev/null)" = "/dev/mapper/$mapper" ]; then
    echo "$env: unlocked, $root is /dev/mapper/$mapper"
    df -h --output=size,used,avail,pcent "$root" | sed 's/^/  /'
    if command -v repquota >/dev/null; then
      repquota -P -s "$root" 2>/dev/null | sed -n '/^#100[0-9]/s/^/  /p'
    fi
    return 0
  fi
  local flags=""
  [ ! -d "$root" ] || flags="$(lsattr -d "$root" 2>/dev/null | cut -d' ' -f1)"
  if [[ "$flags" == *i* ]]; then
    echo "$env: locked; $root is guarded (immutable), the stateful services cannot start"
  else
    echo "$env: locked, and $root is NOT guarded: run create, or chattr +i on the empty $root"
  fi
  return 1
}

case "${1:-}" in
  create) shift && create "$@" ;;
  open) shift && open_volume "$@" ;;
  close) shift && close_volume "$@" ;;
  status) shift && status "$@" ;;
  *) usage ;;
esac
