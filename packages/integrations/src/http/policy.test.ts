// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { SafeFetchError } from './errors.js';
import { checkHost, checkUrl, isPublicAddress } from './policy.js';

function refusal(run: () => unknown): SafeFetchError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(SafeFetchError);
    return error as SafeFetchError;
  }
  throw new Error('expected a refusal');
}

describe('isPublicAddress', () => {
  test.each([
    ['0.0.0.0', 'this network'],
    ['0.1.2.3', 'this network'],
    ['10.0.0.1', 'private'],
    ['10.255.255.255', 'private'],
    ['100.64.0.1', 'CGNAT'],
    ['100.100.100.200', 'CGNAT (Alibaba metadata)'],
    ['100.127.255.255', 'CGNAT'],
    ['127.0.0.1', 'loopback'],
    ['127.255.255.254', 'loopback'],
    ['169.254.169.254', 'link-local (cloud metadata)'],
    ['169.254.0.1', 'link-local'],
    ['172.16.0.1', 'private'],
    ['172.17.0.2', 'private (Docker bridge)'],
    ['172.31.255.255', 'private'],
    ['192.0.0.192', 'IETF (Oracle metadata)'],
    ['192.0.2.1', 'documentation'],
    ['192.88.99.1', '6to4 relay'],
    ['192.168.1.1', 'private'],
    ['198.18.0.1', 'benchmarking'],
    ['198.51.100.7', 'documentation'],
    ['203.0.113.9', 'documentation'],
    ['224.0.0.1', 'multicast'],
    ['239.255.255.250', 'multicast'],
    ['240.0.0.1', 'reserved'],
    ['255.255.255.255', 'broadcast'],
    ['::', 'unspecified'],
    ['::1', 'loopback'],
    ['::ffff:127.0.0.1', 'IPv4-mapped loopback'],
    ['::ffff:7f00:1', 'IPv4-mapped loopback, hex'],
    ['::ffff:169.254.169.254', 'IPv4-mapped metadata'],
    ['::ffff:8.8.8.8', 'IPv4-mapped, even of a public address'],
    ['::127.0.0.1', 'IPv4-compatible'],
    ['64:ff9b::a00:1', 'NAT64'],
    ['fc00::1', 'ULA'],
    ['fd00:ec2::254', 'ULA (AWS metadata)'],
    ['fe80::1', 'link-local'],
    ['fec0::1', 'site-local'],
    ['ff02::1', 'multicast'],
    ['2001::1', 'Teredo'],
    ['2001:db8::1', 'documentation'],
    ['2002:7f00:1::1', '6to4 of 127.0.0.1'],
    ['3fff::1', 'documentation'],
    ['not-an-ip', 'not an address'],
    ['', 'empty'],
  ])('%s is not public (%s)', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  test.each([
    '8.8.8.8',
    '1.1.1.1',
    '93.184.216.34',
    '172.32.0.1',
    '100.128.0.1',
    '2606:4700::1111',
    '2a00:1450::1',
  ])('%s is public', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
});

describe('checkUrl', () => {
  // The WHATWG URL parser canonicalises numeric IPv4 forms before the address check sees them.
  test.each([
    ['https://127.0.0.1/', 'address_not_allowed'],
    ['https://2130706433/', 'address_not_allowed'], // decimal 127.0.0.1
    ['https://0x7f000001/', 'address_not_allowed'], // hex
    ['https://0x7f.0.0.1/', 'address_not_allowed'], // hex octet
    ['https://0177.0.0.1/', 'address_not_allowed'], // octal
    ['https://017700000001/', 'address_not_allowed'], // octal whole
    ['https://127.1/', 'address_not_allowed'], // short form
    ['https://127.0.0.1./', 'address_not_allowed'], // trailing dot
    ['https://0/', 'address_not_allowed'], // 0.0.0.0
    ['https://2852039166/', 'address_not_allowed'], // decimal 169.254.169.254
    ['https://169.254.169.254/latest/meta-data/', 'address_not_allowed'],
    ['https://[::1]/', 'address_not_allowed'],
    ['https://[0:0:0:0:0:0:0:1]/', 'address_not_allowed'],
    ['https://[::ffff:127.0.0.1]/', 'address_not_allowed'],
    ['https://[::ffff:a9fe:a9fe]/', 'address_not_allowed'], // mapped 169.254.169.254
    ['https://[fd00:ec2::254]/', 'address_not_allowed'],
    ['https://[fe80::1]/', 'address_not_allowed'],
    ['https://10.0.0.5:8443/', 'address_not_allowed'],
    ['https://100.100.100.200/', 'address_not_allowed'],
    ['https://postgres/', 'host_not_allowed'],
    ['https://postgres:5432/', 'host_not_allowed'],
    ['https://postgres./', 'host_not_allowed'],
    ['https://powersync:8080/', 'host_not_allowed'],
    ['https://otel-collector:4318/', 'host_not_allowed'],
    ['https://api/', 'host_not_allowed'],
    ['https://localhost/', 'host_not_allowed'],
    ['https://LOCALHOST./', 'host_not_allowed'],
    ['https://api.localhost/', 'host_not_allowed'],
    ['https://grafana.internal/', 'host_not_allowed'],
    ['https://metadata.google.internal/', 'host_not_allowed'],
    ['https://printer.local/', 'host_not_allowed'],
    ['https://router.home.arpa/', 'host_not_allowed'],
    ['https://1.0.0.127.in-addr.arpa/', 'host_not_allowed'],
    ['http://postgres:5432/', 'scheme_not_allowed'],
    ['http://caldav.example.com/', 'scheme_not_allowed'],
    ['ftp://caldav.example.com/', 'scheme_not_allowed'],
    ['file:///etc/passwd', 'scheme_not_allowed'],
    ['gopher://caldav.example.com/', 'scheme_not_allowed'],
    ['https://user:secret@caldav.example.com/', 'credentials_in_url'],
    ['https://user@caldav.example.com/', 'credentials_in_url'],
    ['not a url', 'invalid_url'],
    ['https://[fe80::1%25eth0]/', 'invalid_url'],
  ])('%s is refused with %s', (url, code) => {
    const error = refusal(() => checkUrl(url));
    expect(error.code).toBe(code);
    expect(error.blocked).toBe(true);
  });

  test('a public name passes and is still to be resolved', () => {
    expect(checkUrl('https://CalDAV.Example.com./dav/').host).toEqual({
      kind: 'name',
      name: 'caldav.example.com',
    });
  });

  test('a public IP literal passes as an address', () => {
    expect(checkUrl('https://93.184.216.34/').host).toEqual({
      kind: 'address',
      address: '93.184.216.34',
      family: 4,
    });
    expect(checkUrl('https://[2606:4700::1111]/').host).toEqual({
      kind: 'address',
      address: '2606:4700::1111',
      family: 6,
    });
  });

  test('a relative redirect resolves against the current URL and is checked again', () => {
    const base = new URL('https://caldav.example.com/a/b');
    expect(checkUrl('../c', base).url.href).toBe('https://caldav.example.com/c');
    expect(refusal(() => checkUrl('//127.0.0.1/x', base)).code).toBe('address_not_allowed');
    expect(refusal(() => checkUrl('http://caldav.example.com/x', base)).code).toBe(
      'scheme_not_allowed',
    );
  });

  test('a refusal does not carry the path, query or credentials', () => {
    for (const url of [
      'https://10.0.0.1/secret-path?token=abc',
      'https://u:p4ss@caldav.example.com/secret-path?token=abc',
      'http://caldav.example.com/secret-path?token=abc',
    ]) {
      const error = refusal(() => checkUrl(url));
      expect(error.message).not.toMatch(/secret-path|token|abc|p4ss/);
    }
  });
});

describe('checkHost', () => {
  test('single-label names (Compose service names) are refused without a lookup', () => {
    for (const name of ['postgres', 'redis', 'minio', 'grafana', 'loki', 'tempo', 'worker']) {
      expect(refusal(() => checkHost(name)).code).toBe('host_not_allowed');
    }
  });
});
