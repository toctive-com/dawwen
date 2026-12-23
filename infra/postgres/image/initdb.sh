#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-only
# Run by the image's entrypoint once, when it creates the data directory.
set -eu
exec /usr/local/bin/dawwen-roles
