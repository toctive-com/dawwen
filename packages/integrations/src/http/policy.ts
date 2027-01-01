// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The target rules of 02 §9.5 "Outbound HTTP policy": which URLs, host names and IP addresses a server-side request to
 * a user-supplied URL may reach. Pure functions, no I/O; `safeFetch` applies them to every hop before it connects.
 */
import { BlockList, isIP } from 'node:net';
import { SafeFetchError } from './errors.js';

/**
 * IPv4 ranges that are never reachable (IANA special-purpose registry). Cloud metadata services sit inside them:
 * 169.254.169.254 (AWS, GCP, Azure, DigitalOcean, Hetzner) in link-local, 100.100.100.200 (Alibaba) in CGNAT,
 * 192.0.0.192 (Oracle) in the IETF protocol block.
 */
const IPV4_DENIED: readonly (readonly [network: string, prefix: number, what: string])[] = [
  ['0.0.0.0', 8, 'this network'],
  ['10.0.0.0', 8, 'private'],
  ['100.64.0.0', 10, 'CGNAT'],
  ['127.0.0.0', 8, 'loopback'],
  ['169.254.0.0', 16, 'link-local, cloud metadata'],
  ['172.16.0.0', 12, 'private (Docker networks)'],
  ['192.0.0.0', 24, 'IETF protocol assignments'],
  ['192.0.2.0', 24, 'documentation'],
  ['192.88.99.0', 24, '6to4 relay anycast'],
  ['192.168.0.0', 16, 'private'],
  ['198.18.0.0', 15, 'benchmarking'],
  ['198.51.100.0', 24, 'documentation'],
  ['203.0.113.0', 24, 'documentation'],
  ['224.0.0.0', 4, 'multicast'],
  ['240.0.0.0', 4, 'reserved, broadcast'],
];

/**
 * IPv6 is allowed only inside global unicast 2000::/3. That alone excludes loopback ::1, unspecified ::, IPv4-mapped
 * ::ffff:0:0/96, IPv4-compatible ::/96, NAT64 64:ff9b::/96, ULA fc00::/7 (AWS metadata fd00:ec2::254), link-local
 * fe80::/10, site-local fec0::/10 and multicast ff00::/8. These parts of 2000::/3 are excluded as well:
 */
const IPV6_DENIED_GLOBAL: readonly (readonly [network: string, prefix: number, what: string])[] = [
  ['2001::', 23, 'IETF protocol assignments (Teredo, ORCHID)'],
  ['2001:db8::', 32, 'documentation'],
  ['2002::', 16, '6to4, embeds an IPv4 address'],
  ['3fff::', 20, 'documentation'],
];

const ipv4Denied = new BlockList();
for (const [network, prefix] of IPV4_DENIED) ipv4Denied.addSubnet(network, prefix, 'ipv4');

const ipv6Global = new BlockList();
ipv6Global.addSubnet('2000::', 3, 'ipv6');

const ipv6Denied = new BlockList();
for (const [network, prefix] of IPV6_DENIED_GLOBAL) ipv6Denied.addSubnet(network, prefix, 'ipv6');

/**
 * Special-use and internal name suffixes that never name a public server. Single-label names (Compose service names such
 * as `postgres`, `powersync`, `api`, `otel-collector`, and `localhost`) are refused separately.
 */
const DENIED_SUFFIXES: readonly string[] = [
  'localhost',
  'local',
  'localdomain',
  'internal',
  'intranet',
  'lan',
  'home.arpa',
  'arpa',
  'invalid',
  'onion',
];

/** True when `address` (an IPv4 or IPv6 literal, without brackets) is a public unicast address that may be reached. */
export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !ipv4Denied.check(address, 'ipv4');
    case 6:
      return ipv6Global.check(address, 'ipv6') && !ipv6Denied.check(address, 'ipv6');
    default:
      return false;
  }
}

/** A host that passed the name rules: an IP literal to connect to as it is, or a name still to be resolved. */
export type CheckedHost =
  | { readonly kind: 'address'; readonly address: string; readonly family: 4 | 6 }
  | { readonly kind: 'name'; readonly name: string };

/**
 * Checks a URL `hostname` as the WHATWG URL parser gives it. The parser has already turned the decimal, octal, hex and
 * short IPv4 forms (`2130706433`, `0x7f.1`, `0177.0.0.1`, `127.1`) into dotted quads and lower-cased the name, so an IP
 * literal here is in one canonical form. IPv6 literals keep their brackets.
 */
export function checkHost(hostname: string): CheckedHost {
  const literal =
    hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
  const family = isIP(literal);
  if (family !== 0) {
    if (!isPublicAddress(literal)) {
      throw new SafeFetchError(
        'address_not_allowed',
        `The address ${hostname} is not a public address`,
        {
          host: hostname,
        },
      );
    }
    return { kind: 'address', address: literal, family: family === 4 ? 4 : 6 };
  }

  // One trailing dot makes a name absolute (`postgres.`); it names the same host.
  const name = (hostname.endsWith('.') ? hostname.slice(0, -1) : hostname).toLowerCase();
  const labels = name.split('.');
  if (labels.length < 2 || labels.some((label) => label.length === 0)) {
    throw new SafeFetchError(
      'host_not_allowed',
      `The host ${hostname} is not a public domain name`,
      { host: hostname },
    );
  }
  if (DENIED_SUFFIXES.some((suffix) => name === suffix || name.endsWith(`.${suffix}`))) {
    throw new SafeFetchError('host_not_allowed', `The host ${hostname} is an internal name`, {
      host: hostname,
    });
  }
  return { kind: 'name', name };
}

/**
 * Parses and checks a request or redirect target: `https` only, no user name or password in the URL, and a host that
 * passes {@link checkHost}. `base` resolves a relative redirect `Location`.
 */
export function checkUrl(
  input: string | URL,
  base?: URL,
): { readonly url: URL; readonly host: CheckedHost } {
  let url: URL;
  try {
    url = new URL(input, base);
  } catch {
    // No `cause`: Node's URL error keeps the whole input (credentials, path, query) in `cause.input`.
    throw new SafeFetchError('invalid_url', 'The URL is not valid');
  }
  if (url.protocol !== 'https:') {
    throw new SafeFetchError(
      'scheme_not_allowed',
      `Only https URLs are allowed, not ${url.protocol}`,
      {
        host: url.hostname,
      },
    );
  }
  if (url.username !== '' || url.password !== '') {
    throw new SafeFetchError(
      'credentials_in_url',
      'The URL must not carry a user name or password',
      {
        host: url.hostname,
      },
    );
  }
  return { url, host: checkHost(url.hostname) };
}
