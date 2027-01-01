# Outbound HTTP to user-supplied URLs

When the server requests a URL that a user, a client or outside content gave it (a CalDAV server, a Web Push endpoint),
the request goes through `safeFetch` from `@dawwen/integrations/http` and nothing else: not `fetch`, not `https.request`,
not a library's own client ([02-architecture](plan/02-architecture.md) §9.5, T4.3-16). Fixed vendor APIs (OpenRouter,
WhatsApp Cloud API, Google, Microsoft) keep their own clients with a host allow-list.

## Use

```ts
import { safeFetch, SafeFetchError } from '@dawwen/integrations/http';

try {
  const response = await safeFetch(url, {
    method: 'PROPFIND',
    headers: { authorization, depth: '1', 'content-type': 'application/xml' },
    body,
  });
  if (!response.ok) throw new Error(`CalDAV answered ${response.status}`);
  parse(response.text());
} catch (error) {
  if (error instanceof SafeFetchError && error.blocked) {
    // Show "العنوان ده مش مسموح". Log `error.code` and `error.host`: they carry no path, query or credentials.
  }
  throw error;
}
```

`createSafeFetch({ ... })` makes one with other limits. The limits can only be made smaller than the policy's:
`maxRedirects` is at most 3.

| Option             | Default | Covers                                                   |
| ------------------ | ------- | -------------------------------------------------------- |
| `connectTimeoutMs` | 5 s     | DNS, and TCP with the TLS handshake, of each hop         |
| `readTimeoutMs`    | 15 s    | silence on the connection once TLS is up                 |
| `totalTimeoutMs`   | 30 s    | the whole request: every redirect and the body           |
| `maxResponseBytes` | 5 MiB   | the body, by `Content-Length` and while it streams       |
| `maxRedirects`     | 3       | redirects followed; one more fails with `too_many_redirects` |

The response is read whole (`body`, `text()`, `json()`) and is never decompressed: `safeFetch` asks for `identity`.

## What it refuses

- Any scheme but `https`, and URLs with a user name or password in them.
- Names of one label (`postgres`, `api`, `powersync`, `otel-collector`, `localhost`, `postgres.`) and internal suffixes
  (`.localhost`, `.local`, `.internal`, `.lan`, `.home.arpa`, …), before any DNS lookup.
- Addresses that are not public: private, loopback, link-local (cloud metadata `169.254.169.254`), CGNAT, documentation,
  benchmarking, multicast and reserved IPv4; for IPv6 anything outside global unicast `2000::/3` (so loopback, ULA,
  link-local, IPv4-mapped `::ffff:…`, NAT64), and 6to4, Teredo and documentation inside it. Decimal, octal and hex
  IPv4 spellings (`2130706433`, `0177.0.0.1`, `0x7f.1`) are the same address after URL parsing and are refused too.
- A name with any non-public address among its DNS answers.
- Every redirect hop is checked again in the same way before it is connected to.

## How it connects

The name is resolved once, all answers are checked, and the socket is opened to the checked IP literal, so no second
lookup can give the connection another address (DNS rebinding). TLS still sends the name as SNI and checks the
certificate against it; `Host` is the URL host. There is no agent, no pooled socket and no proxy: `HTTP(S)_PROXY` and
`NODE_USE_ENV_PROXY` are not used. The caller cannot set `Host`, `Connection`, `Proxy-Authorization`,
`Transfer-Encoding`, `Content-Length` or `Accept-Encoding`. A redirect to another origin (scheme, host or port) drops
`Authorization`, `Cookie` and any header named in `credentialHeaders`; a 303 (and a 301/302 after POST) becomes a GET
without a body.

## Tests

`packages/integrations/src/http/*.test.ts` run against a local TLS server with a certificate made in memory
(`packages/integrations/test/tls-fixture.ts`). An injected resolver maps test names to public addresses and an injected
dialler records the pinned address before it connects to the local server, so tests never reach the network. Blocked
targets assert that the dialler was never asked for them, and that a listening local socket saw no connection.
