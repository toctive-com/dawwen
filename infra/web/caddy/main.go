// SPDX-License-Identifier: AGPL-3.0-only

// Caddy with its standard modules, built here because its releases wait weeks for security fixes of Go and libraries.
package main

import (
	caddycmd "github.com/caddyserver/caddy/v2/cmd"

	_ "github.com/caddyserver/caddy/v2/modules/standard"
)

func main() {
	caddycmd.Main()
}
