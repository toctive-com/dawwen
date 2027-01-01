// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `safeFetch` against a local TLS server. Test names resolve (through an injected resolver) to public addresses, and the
 * injected dialler records the pinned address it is asked for, then connects to the local server instead, so no test
 * touches the network. Blocked targets assert that the dialler was never asked for them, and the real-dialler cases
 * assert that a listening local server saw no connection at all.
 */
import { once } from 'node:events';
import { inspect } from 'node:util';
import { createServer as createHttpsServer, type Server as HttpsServer } from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  connect,
  createServer as createTcpServer,
  type AddressInfo,
  type Server as TcpServer,
} from 'node:net';
import type { TLSSocket } from 'node:tls';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { selfSignedCertificate } from '../../test/tls-fixture.js';
import { SafeFetchError } from './errors.js';
import {
  createSafeFetch,
  safeFetch,
  type DialTarget,
  type Resolver,
  type SafeFetchOptions,
} from './safe-fetch.js';

const NAMES = ['caldav.example.com', 'push.example.net', 'v6.example.org'];
const certificate = selfSignedCertificate({ dns: NAMES, ip: ['93.184.216.34'] });

const DNS: Record<string, readonly string[]> = {
  'caldav.example.com': ['93.184.216.34'],
  'push.example.net': ['93.184.216.35'],
  'v6.example.org': ['2606:4700::1111'],
  'mismatch.example.com': ['93.184.216.36'],
  'private.example.com': ['10.1.2.3'],
  'docker.example.com': ['172.18.0.5'],
  'loopback.example.com': ['127.0.0.1'],
  'metadata.example.com': ['169.254.169.254'],
  'cgnat.example.com': ['100.100.100.200'],
  'mapped.example.com': ['::ffff:127.0.0.1'],
  'ula.example.com': ['fd00:ec2::254'],
  'v6-loopback.example.com': ['::1'],
  'rebind.example.com': ['93.184.216.34', '10.0.0.1'],
  'garbage.example.com': ['not-an-address'],
  'empty.example.com': [],
};

interface Seen {
  readonly host: string | undefined;
  readonly servername: string | false | null | undefined;
  readonly method: string | undefined;
  readonly url: string | undefined;
  readonly headers: IncomingMessage['headers'];
  readonly body: string;
}

let server: HttpsServer;
let serverPort: number;
let seen: Seen[];
let resolved: string[];
let dialled: DialTarget[];

const resolve: Resolver = (hostname) => {
  resolved.push(hostname);
  const addresses = DNS[hostname];
  if (addresses === undefined) {
    return Promise.reject(Object.assign(new Error(`ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' }));
  }
  return Promise.resolve(
    addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
  );
};

const dial = (target: DialTarget) => {
  dialled.push(target);
  return connect({ host: '127.0.0.1', port: serverPort });
};

function fetcher(options: SafeFetchOptions = {}) {
  return createSafeFetch({ resolve, dial, ca: certificate.cert, ...options });
}

async function refusal(promise: Promise<unknown>): Promise<SafeFetchError> {
  const error = await promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(SafeFetchError);
  return error as SafeFetchError;
}

function route(req: IncomingMessage, res: ServerResponse, body: string): void {
  const url = new URL(req.url ?? '/', 'https://test.invalid');
  const to = url.searchParams.get('to');
  switch (url.pathname) {
    case '/ok':
      res.writeHead(200, { 'content-type': 'text/plain', 'x-reply': 'yes' }).end('hello');
      return;
    case '/json':
      res.writeHead(207, 'Multi-Status', { 'content-type': 'application/json' }).end('{"a":1}');
      return;
    case '/echo':
      res.writeHead(200).end(JSON.stringify({ method: req.method, body }));
      return;
    case '/redirect':
      res
        .writeHead(Number(url.searchParams.get('status') ?? 302), { location: to ?? '/ok' })
        .end('moved');
      return;
    case '/declared':
      // Declares a large body it does not send (HEAD, 204, 304).
      res.writeHead(Number(url.searchParams.get('status') ?? 200), { 'content-length': '999999' });
      res.end();
      return;
    case '/no-location':
      res.writeHead(300).end('choices');
      return;
    case '/chain': {
      const left = Number(url.searchParams.get('n'));
      if (left === 0) res.writeHead(200).end('end of chain');
      else res.writeHead(302, { location: `/chain?n=${left - 1}` }).end();
      return;
    }
    case '/big':
      res.writeHead(200, { 'content-length': String(2048) }).end('x'.repeat(2048));
      return;
    case '/big-chunked':
      res.writeHead(200);
      for (let i = 0; i < 8; i += 1) res.write('x'.repeat(256));
      res.end();
      return;
    case '/stall':
      res.writeHead(200);
      res.write('start');
      return; // never ends
    case '/trickle': {
      res.writeHead(200);
      const timer = setInterval(() => res.write('.'), 20);
      res.once('close', () => clearInterval(timer));
      return;
    }
    default:
      res.writeHead(404).end();
  }
}

beforeAll(async () => {
  server = createHttpsServer({ key: certificate.key, cert: certificate.cert }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString();
      seen.push({
        host: req.headers.host,
        servername: (req.socket as TLSSocket).servername,
        method: req.method,
        url: req.url,
        headers: req.headers,
        body,
      });
      route(req, res, body);
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  serverPort = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  server.close();
  await once(server, 'close');
});

beforeEach(() => {
  seen = [];
  resolved = [];
  dialled = [];
});

describe('allowed targets', () => {
  test('resolves once, pins the checked address, and keeps the name for SNI, the certificate and Host', async () => {
    const response = await fetcher()('https://caldav.example.com/ok?x=1');
    expect(response.status).toBe(200);
    expect(response.ok).toBe(true);
    expect(response.text()).toBe('hello');
    expect(response.headers.get('x-reply')).toBe('yes');
    expect(response.url).toBe('https://caldav.example.com/ok?x=1');
    expect(response.redirected).toBe(false);
    expect(resolved).toEqual(['caldav.example.com']);
    expect(dialled).toEqual([
      { address: '93.184.216.34', family: 4, port: 443, hostname: 'caldav.example.com' },
    ]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      host: 'caldav.example.com',
      servername: 'caldav.example.com',
      url: '/ok?x=1',
    });
    expect(seen[0]!.headers['accept-encoding']).toBe('identity');
    expect(seen[0]!.headers['connection']).toBe('close');
  });

  test('an IPv6 answer is pinned as IPv6, and a non-default port is kept in Host', async () => {
    await fetcher()('https://v6.example.org:8443/ok');
    expect(dialled).toEqual([
      { address: '2606:4700::1111', family: 6, port: 8443, hostname: 'v6.example.org' },
    ]);
    expect(seen[0]!.host).toBe('v6.example.org:8443');
  });

  test('a public IP literal is connected to without a lookup and without SNI', async () => {
    const response = await fetcher()('https://93.184.216.34/ok');
    expect(response.status).toBe(200);
    expect(resolved).toEqual([]);
    expect(dialled.map((target) => target.address)).toEqual(['93.184.216.34']);
    expect(seen[0]!.servername).toBeFalsy();
  });

  test('CalDAV methods, bodies and the response body come through', async () => {
    const response = await fetcher()('https://caldav.example.com/echo', {
      method: 'PROPFIND',
      headers: { depth: '1', 'content-type': 'application/xml' },
      body: '<propfind/>',
    });
    expect(response.json()).toEqual({ method: 'PROPFIND', body: '<propfind/>' });
    expect(seen[0]!.headers['depth']).toBe('1');
    expect(seen[0]!.headers['content-length']).toBe('11');

    const multi = await fetcher()('https://caldav.example.com/json', {
      method: 'report',
      body: 'x',
    });
    expect(multi.status).toBe(207);
    expect(multi.statusText).toBe('Multi-Status');
    expect(multi.json()).toEqual({ a: 1 });
  });

  test('the caller cannot set Host, proxy credentials, framing or compression headers', async () => {
    await fetcher()('https://caldav.example.com/ok', {
      headers: {
        host: 'postgres:5432',
        'proxy-authorization': 'Basic Zm9vOmJhcg==',
        'transfer-encoding': 'chunked',
        'accept-encoding': 'gzip',
        connection: 'keep-alive',
      },
    });
    const headers = seen[0]!.headers;
    expect(headers.host).toBe('caldav.example.com');
    expect(headers['proxy-authorization']).toBeUndefined();
    expect(headers['transfer-encoding']).toBeUndefined();
    expect(headers['accept-encoding']).toBe('identity');
    expect(headers['connection']).toBe('close');
  });

  test('proxy settings in the environment are not used', async () => {
    const saved = { ...process.env };
    Object.assign(process.env, {
      HTTPS_PROXY: 'http://proxy.example.com:3128',
      https_proxy: 'http://proxy.example.com:3128',
      HTTP_PROXY: 'http://proxy.example.com:3128',
      ALL_PROXY: 'http://proxy.example.com:3128',
      NO_PROXY: '',
    });
    try {
      const response = await fetcher()('https://caldav.example.com/ok');
      expect(response.status).toBe(200);
      expect(resolved).toEqual(['caldav.example.com']);
      expect(dialled.map((target) => target.address)).toEqual(['93.184.216.34']);
    } finally {
      for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY']) {
        if (saved[key] === undefined) Reflect.deleteProperty(process.env, key);
        else process.env[key] = saved[key];
      }
    }
  });
});

describe('blocked targets: zero outbound connections', () => {
  test.each([
    ['http://postgres:5432/', 'scheme_not_allowed'],
    ['https://postgres:5432/', 'host_not_allowed'],
    ['https://postgres./', 'host_not_allowed'],
    ['https://powersync/', 'host_not_allowed'],
    ['https://localhost/', 'host_not_allowed'],
    ['https://metadata.google.internal/computeMetadata/v1/', 'host_not_allowed'],
    ['https://169.254.169.254/latest/meta-data/', 'address_not_allowed'],
    ['https://2852039166/latest/meta-data/', 'address_not_allowed'],
    ['https://127.0.0.1/', 'address_not_allowed'],
    ['https://2130706433/', 'address_not_allowed'],
    ['https://0x7f.0.0.1/', 'address_not_allowed'],
    ['https://0177.0.0.1/', 'address_not_allowed'],
    ['https://127.1/', 'address_not_allowed'],
    ['https://0.0.0.0/', 'address_not_allowed'],
    ['https://10.0.0.5/', 'address_not_allowed'],
    ['https://172.17.0.1/', 'address_not_allowed'],
    ['https://192.168.0.1/', 'address_not_allowed'],
    ['https://100.100.100.200/', 'address_not_allowed'],
    ['https://[::1]/', 'address_not_allowed'],
    ['https://[::]/', 'address_not_allowed'],
    ['https://[::ffff:127.0.0.1]/', 'address_not_allowed'],
    ['https://[::ffff:169.254.169.254]/', 'address_not_allowed'],
    ['https://[fd00:ec2::254]/', 'address_not_allowed'],
    ['https://[fe80::1]/', 'address_not_allowed'],
    ['https://[64:ff9b::a9fe:a9fe]/', 'address_not_allowed'],
    ['https://[2002:a9fe:a9fe::1]/', 'address_not_allowed'],
    ['https://private.example.com/', 'address_not_allowed'],
    ['https://docker.example.com/', 'address_not_allowed'],
    ['https://loopback.example.com/', 'address_not_allowed'],
    ['https://metadata.example.com/', 'address_not_allowed'],
    ['https://cgnat.example.com/', 'address_not_allowed'],
    ['https://mapped.example.com/', 'address_not_allowed'],
    ['https://ula.example.com/', 'address_not_allowed'],
    ['https://v6-loopback.example.com/', 'address_not_allowed'],
    ['https://rebind.example.com/', 'address_not_allowed'],
    ['https://user:secret@caldav.example.com/', 'credentials_in_url'],
    ['file:///etc/passwd', 'scheme_not_allowed'],
  ])('%s → %s', async (url, code) => {
    const error = await refusal(fetcher()(url));
    expect(error.code).toBe(code);
    expect(error.blocked).toBe(true);
    expect(dialled).toEqual([]);
    expect(seen).toEqual([]);
  });

  test('names are never looked up when the name itself is refused', async () => {
    await refusal(fetcher()('https://postgres/'));
    await refusal(fetcher()('https://api.localhost/'));
    expect(resolved).toEqual([]);
  });

  test.each([
    ['https://10.0.0.5/', 'address_not_allowed'],
    ['https://169.254.169.254/latest/meta-data/', 'address_not_allowed'],
    ['https://[::1]/', 'address_not_allowed'],
    ['https://private.example.com/', 'address_not_allowed'],
    ['https://postgres:5432/', 'host_not_allowed'],
    ['http://caldav.example.com/ok', 'scheme_not_allowed'],
    ['//127.0.0.1/', 'address_not_allowed'],
  ])('a redirect to %s is refused before connecting to it', async (to, code) => {
    const error = await refusal(
      fetcher()(`https://caldav.example.com/redirect?to=${encodeURIComponent(to)}`),
    );
    expect(error.code).toBe(code);
    // Only the first, allowed hop was dialled.
    expect(dialled.map((target) => target.address)).toEqual(['93.184.216.34']);
    expect(seen.map((request) => request.url)).toEqual([`/redirect?to=${encodeURIComponent(to)}`]);
  });

  test('DNS failures, empty and malformed answers are refused', async () => {
    expect((await refusal(fetcher()('https://nowhere.example.com/'))).code).toBe('dns_failed');
    expect((await refusal(fetcher()('https://empty.example.com/'))).code).toBe('dns_failed');
    expect((await refusal(fetcher()('https://garbage.example.com/'))).code).toBe('dns_failed');
    expect(dialled).toEqual([]);
  });

  test('refusals never carry the path, query or credentials', async () => {
    for (const url of [
      'https://private.example.com/secret-path?token=abc',
      'https://u:p4ss@caldav.example.com/secret-path?token=abc',
      'https://10.0.0.1/secret-path?token=abc',
    ]) {
      const error = await refusal(fetcher()(url));
      expect(`${error.message} ${error.host ?? ''}`).not.toMatch(/secret-path|token|abc|p4ss/);
    }
  });

  test('no refusal carries the URL anywhere in the error, cause chain included', async () => {
    const secret = /secret-path|token|abc|s3cret|p4ss/;
    for (const url of [
      'https://user:s3cret@exa mple.com/secret-path?token=abc', // invalid: Node's error keeps `input`
      'https://user:s3cret@[::1/secret-path?token=abc',
      'http://user:s3cret@caldav.example.com/secret-path?token=abc',
      'https://u:p4ss@caldav.example.com/secret-path?token=abc',
      'https://private.example.com/secret-path?token=abc',
      'https://nowhere.example.com/secret-path?token=abc',
      'https://10.0.0.1/secret-path?token=abc',
    ]) {
      const error = await refusal(fetcher()(url));
      expect(inspect(error, { depth: 5 })).not.toMatch(secret);
      expect(JSON.stringify(error)).not.toMatch(secret);
    }
    const header = await refusal(
      fetcher()('https://caldav.example.com/ok', {
        headers: { authorization: 'Bearer s3cret\r\nx: 1' },
      }),
    );
    expect(header.code).toBe('invalid_request');
    expect(inspect(header, { depth: 5 })).not.toMatch(secret);
  });
});

describe('blocked targets with the real resolver and dialler', () => {
  let listener: TcpServer;
  let port: number;
  let connections: number;

  beforeAll(async () => {
    listener = createTcpServer((socket) => {
      connections += 1;
      socket.destroy();
    });
    listener.listen(0, '127.0.0.1');
    await once(listener, 'listening');
    port = (listener.address() as AddressInfo).port;
  });
  afterAll(() => {
    listener.close();
  });
  beforeEach(() => {
    connections = 0;
  });

  test('loopback in every spelling reaches no listening socket', async () => {
    for (const host of [
      '127.0.0.1',
      '2130706433',
      '0x7f000001',
      '0177.0.0.1',
      '127.1',
      '[::ffff:127.0.0.1]',
      '[::1]',
      'localhost',
      'localhost.',
    ]) {
      const error = await refusal(safeFetch(`https://${host}:${port}/`));
      expect(error.blocked).toBe(true);
    }
    expect(connections).toBe(0);
  });
});

describe('redirects', () => {
  test('follows up to 3 redirects, checking each hop', async () => {
    const response = await fetcher()('https://caldav.example.com/chain?n=3');
    expect(response.text()).toBe('end of chain');
    expect(response.redirected).toBe(true);
    expect(response.url).toBe('https://caldav.example.com/chain?n=0');
    expect(resolved).toHaveLength(4);
    expect(dialled).toHaveLength(4);
  });

  test('a fourth redirect is refused without following it', async () => {
    const error = await refusal(fetcher()('https://caldav.example.com/chain?n=4'));
    expect(error.code).toBe('too_many_redirects');
    expect(dialled).toHaveLength(4);
  });

  test('maxRedirects can be lowered, not raised', async () => {
    expect(
      (await refusal(fetcher({ maxRedirects: 0 })('https://caldav.example.com/chain?n=1'))).code,
    ).toBe('too_many_redirects');
    expect(() => createSafeFetch({ maxRedirects: 4 })).toThrow(RangeError);
    expect(() => createSafeFetch({ maxRedirects: -1 })).toThrow(RangeError);
    expect(() => createSafeFetch({ totalTimeoutMs: 0 })).toThrow(RangeError);
  });

  test('timeouts above the timer maximum are refused (setTimeout would fire after 1 ms)', () => {
    expect(() => createSafeFetch({ totalTimeoutMs: 2 ** 31 })).toThrow(RangeError);
    expect(() => createSafeFetch({ connectTimeoutMs: Number.MAX_SAFE_INTEGER })).toThrow(
      RangeError,
    );
    expect(() => createSafeFetch({ readTimeoutMs: 2 ** 31 - 1 })).not.toThrow();
  });

  test('a cross-origin redirect drops Authorization, Cookie and marked credential headers', async () => {
    const to = 'https://push.example.net/ok';
    await fetcher()(`https://caldav.example.com/redirect?to=${encodeURIComponent(to)}`, {
      headers: { authorization: 'Bearer t0ken', cookie: 'sid=1', 'x-api-key': 'k3y', depth: '0' },
      credentialHeaders: ['X-Api-Key'],
    });
    expect(seen).toHaveLength(2);
    expect(seen[0]!.headers).toMatchObject({
      authorization: 'Bearer t0ken',
      cookie: 'sid=1',
      'x-api-key': 'k3y',
    });
    expect(seen[1]!.host).toBe('push.example.net');
    expect(seen[1]!.servername).toBe('push.example.net');
    expect(seen[1]!.headers['authorization']).toBeUndefined();
    expect(seen[1]!.headers['cookie']).toBeUndefined();
    expect(seen[1]!.headers['x-api-key']).toBeUndefined();
    expect(seen[1]!.headers['depth']).toBe('0');
    expect(dialled.map((target) => target.address)).toEqual(['93.184.216.34', '93.184.216.35']);
  });

  test('a different port is another origin too', async () => {
    const to = 'https://caldav.example.com:8443/ok';
    await fetcher()(`https://caldav.example.com/redirect?to=${encodeURIComponent(to)}`, {
      headers: { authorization: 'Bearer t0ken' },
    });
    expect(seen[1]!.headers['authorization']).toBeUndefined();
  });

  test('a same-origin redirect keeps the credentials', async () => {
    await fetcher()('https://caldav.example.com/redirect?to=%2Fok', {
      headers: { authorization: 'Bearer t0ken' },
    });
    expect(seen[1]!.headers['authorization']).toBe('Bearer t0ken');
  });

  test('credentials dropped on the way out stay dropped when the chain comes back', async () => {
    const back = 'https://caldav.example.com/ok';
    const via = `https://push.example.net/redirect?to=${encodeURIComponent(back)}`;
    await fetcher()(`https://caldav.example.com/redirect?to=${encodeURIComponent(via)}`, {
      headers: { authorization: 'Bearer t0ken' },
    });
    expect(seen.map((request) => request.headers['authorization'])).toEqual([
      'Bearer t0ken',
      undefined,
      undefined,
    ]);
  });

  test('303 turns the request into a body-less GET; 307 and 308 keep method and body', async () => {
    const init = { method: 'POST', body: 'payload', headers: { 'content-type': 'text/plain' } };
    const see = await fetcher()(`https://caldav.example.com/redirect?status=303&to=%2Fecho`, init);
    expect(see.json()).toEqual({ method: 'GET', body: '' });
    expect(seen[1]!.headers['content-type']).toBeUndefined();

    for (const status of [307, 308]) {
      const kept = await fetcher()(
        `https://caldav.example.com/redirect?status=${status}&to=%2Fecho`,
        init,
      );
      expect(kept.json()).toEqual({ method: 'POST', body: 'payload' });
    }
  });

  test('a 3xx without Location is returned as it is', async () => {
    const response = await fetcher()('https://caldav.example.com/no-location');
    expect(response.status).toBe(300);
    expect(response.text()).toBe('choices');
  });
});

describe('TLS', () => {
  test('the certificate is verified: an untrusted one fails', async () => {
    const error = await refusal(
      createSafeFetch({ resolve, dial })('https://caldav.example.com/ok'),
    );
    expect(error.code).toBe('connection_failed');
    expect(error.blocked).toBe(false);
    expect(seen).toEqual([]);
  });

  test('the certificate must name the URL host, not just the pinned address', async () => {
    const error = await refusal(fetcher()('https://mismatch.example.com/ok'));
    expect(error.code).toBe('connection_failed');
    expect((error.cause as NodeJS.ErrnoException).code).toBe('ERR_TLS_CERT_ALTNAME_INVALID');
    expect(seen).toEqual([]);
  });
});

describe('limits', () => {
  let silent: TcpServer;
  let silentPort: number;
  let hanging: Array<() => void>;

  beforeAll(async () => {
    silent = createTcpServer(() => {
      // Accepts TCP, never answers the TLS handshake.
    });
    silent.listen(0, '127.0.0.1');
    await once(silent, 'listening');
    silentPort = (silent.address() as AddressInfo).port;
  });
  afterAll(() => {
    silent.close();
  });
  beforeEach(() => {
    hanging = [];
  });
  afterEach(() => {
    for (const release of hanging) release();
    server.closeAllConnections();
  });

  test('HEAD, 204 and 304 may declare a length over the cap: they carry no body', async () => {
    const small = fetcher({ maxResponseBytes: 1024 });
    const head = await small('https://caldav.example.com/declared', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.body).toHaveLength(0);
    for (const status of [204, 304]) {
      const response = await small(`https://caldav.example.com/declared?status=${status}`);
      expect(response.status).toBe(status);
      expect(response.body).toHaveLength(0);
    }
    // A GET of the same declared length is still refused.
    expect((await refusal(small('https://caldav.example.com/declared'))).code).toBe(
      'response_too_large',
    );
  });

  test('a body over the cap is refused, by Content-Length or while streaming', async () => {
    const small = fetcher({ maxResponseBytes: 1024 });
    expect((await refusal(small('https://caldav.example.com/big'))).code).toBe(
      'response_too_large',
    );
    expect((await refusal(small('https://caldav.example.com/big-chunked'))).code).toBe(
      'response_too_large',
    );
    expect(
      (await fetcher({ maxResponseBytes: 2048 })('https://caldav.example.com/big')).body,
    ).toHaveLength(2048);
  });

  test('connect timeout: TCP accepted but no TLS handshake', async () => {
    const stalled = createSafeFetch({
      resolve,
      ca: certificate.cert,
      connectTimeoutMs: 150,
      dial: (target) => {
        dialled.push(target);
        return connect({ host: '127.0.0.1', port: silentPort });
      },
    });
    expect((await refusal(stalled('https://caldav.example.com/ok'))).code).toBe('connect_timeout');
  });

  test('connect timeout also bounds DNS', async () => {
    const slowDns = createSafeFetch({
      dial,
      ca: certificate.cert,
      connectTimeoutMs: 100,
      resolve: () =>
        new Promise((settle) => {
          hanging.push(() => settle([]));
        }),
    });
    expect((await refusal(slowDns('https://caldav.example.com/ok'))).code).toBe('connect_timeout');
    expect(dialled).toEqual([]);
  });

  test('read timeout: the server goes silent', async () => {
    const error = await refusal(
      fetcher({ readTimeoutMs: 150 })('https://caldav.example.com/stall'),
    );
    expect(error.code).toBe('read_timeout');
  });

  test('total timeout: the server keeps trickling', async () => {
    const error = await refusal(
      fetcher({ readTimeoutMs: 1_000, totalTimeoutMs: 250 })('https://caldav.example.com/trickle'),
    );
    expect(error.code).toBe('total_timeout');
  });

  test('the caller can abort, before or during the request', async () => {
    const before = new AbortController();
    before.abort();
    expect(
      (await refusal(fetcher()('https://caldav.example.com/ok', { signal: before.signal }))).code,
    ).toBe('aborted');
    expect(dialled).toEqual([]);

    const during = new AbortController();
    const pending = fetcher()('https://caldav.example.com/stall', { signal: during.signal });
    setTimeout(() => during.abort(), 50);
    expect((await refusal(pending)).code).toBe('aborted');
  });
});

describe('request validation', () => {
  test.each([
    [{ method: 'CONNECT' }],
    [{ method: 'trace' }],
    [{ method: 'GET /x' }],
    [{ method: 'GET', body: 'x' }],
    [{ headers: { 'x-bad': 'a\r\nInjected: 1' } }],
    [{ headers: { 'bad name': 'x' } }],
  ])('%j is refused before any connection', async (init) => {
    const error = await refusal(fetcher()('https://caldav.example.com/ok', init));
    expect(error.code).toBe('invalid_request');
    expect(dialled).toEqual([]);
  });
});
