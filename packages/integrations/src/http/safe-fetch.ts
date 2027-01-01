// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `safeFetch`: the one way server code requests a URL that a user, a client or external content supplied (CalDAV
 * servers, Web Push endpoints), per 02 §9.5 "Outbound HTTP policy" (T4.3-16).
 *
 * - `https` only; no user name or password in the URL.
 * - The host is checked by name (no single-label or internal names, so no Compose service names), then resolved once;
 *   every resolved address must be public (`policy.ts`), and the connection is made to that checked address. The
 *   socket is dialled to the IP literal itself, so no second DNS lookup can hand the connection a different address
 *   (no DNS-rebinding window between check and connect). TLS still sends the name as SNI and verifies the certificate
 *   against it, and the `Host` header carries the name.
 * - Redirects are followed by hand, at most 3, and every hop goes through the same checks. A hop to another origin drops
 *   `Authorization`, `Cookie` and any header the caller marks as a credential.
 * - Connect (DNS + TCP + TLS), read (idle) and total timeouts, and a cap on the response body.
 * - No agent, no connection pool and no proxy: the request never goes through `HTTP(S)_PROXY`/`NODE_USE_ENV_PROXY`
 *   settings, a shared global agent or a reused socket that was pinned for another request.
 */
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import type { IncomingMessage } from 'node:http';
import { connect as netConnect, isIP } from 'node:net';
import type { Duplex } from 'node:stream';
import { connect as tlsConnect, type SecureContextOptions, type TLSSocket } from 'node:tls';
import { SafeFetchError } from './errors.js';
import { checkUrl, isPublicAddress, type CheckedHost } from './policy.js';

/** The most redirects any request follows (02 §9.5). */
export const MAX_REDIRECTS = 3;

export const SAFE_FETCH_DEFAULTS = {
  /** DNS, TCP and the TLS handshake of one hop. */
  connectTimeoutMs: 5_000,
  /** The longest the connection may stay silent once TLS is up. */
  readTimeoutMs: 15_000,
  /** The whole request, redirects and body included. */
  totalTimeoutMs: 30_000,
  maxResponseBytes: 5 * 1024 * 1024,
  maxRedirects: MAX_REDIRECTS,
} as const;

export interface ResolvedAddress {
  readonly address: string;
  readonly family: number;
}

/** Resolves a host name to every address it has. The default uses the system resolver (`dns.lookup`). */
export type Resolver = (hostname: string) => Promise<readonly ResolvedAddress[]>;

export interface DialTarget {
  /** The checked, pinned IP literal to connect to. */
  readonly address: string;
  readonly family: 4 | 6;
  readonly port: number;
  /** The URL host name, for logs; the dialler must not resolve it. */
  readonly hostname: string;
}

/** Opens the TCP connection to the pinned address. TLS is layered on top by `safeFetch`. */
export type Dialer = (target: DialTarget) => Duplex;

export const systemResolver: Resolver = async (hostname) =>
  lookup(hostname, { all: true, order: 'verbatim' });

export const tcpDialer: Dialer = ({ address, family, port }) =>
  // `address` is an IP literal, so `net.connect` does no lookup of its own.
  netConnect({ host: address, family, port });

export interface SafeFetchOptions {
  readonly connectTimeoutMs?: number;
  readonly readTimeoutMs?: number;
  readonly totalTimeoutMs?: number;
  readonly maxResponseBytes?: number;
  /** 0 … {@link MAX_REDIRECTS}. */
  readonly maxRedirects?: number;
  readonly resolve?: Resolver;
  readonly dial?: Dialer;
  /**
   * Trusted CA certificates. Replaces the system roots, so only tests (a local server with its own certificate) set
   * it. Certificate verification itself is never turned off.
   */
  readonly ca?: SecureContextOptions['ca'];
}

export interface SafeFetchInit {
  /** Any token method (CalDAV uses PROPFIND, REPORT, PUT); CONNECT, TRACE and TRACK are refused. */
  readonly method?: string;
  readonly headers?: Headers | Record<string, string> | readonly (readonly [string, string])[];
  readonly body?: string | Uint8Array;
  readonly signal?: AbortSignal;
  /** Further headers that carry credentials; they are dropped, like `Authorization`, on a cross-origin redirect. */
  readonly credentialHeaders?: readonly string[];
}

export interface SafeResponse {
  readonly status: number;
  readonly statusText: string;
  readonly ok: boolean;
  readonly headers: Headers;
  /** The URL of the last hop. */
  readonly url: string;
  readonly redirected: boolean;
  /** The whole body, at most `maxResponseBytes`. */
  readonly body: Uint8Array;
  text(): string;
  json(): unknown;
}

export type SafeFetch = (input: string | URL, init?: SafeFetchInit) => Promise<SafeResponse>;

interface Config {
  readonly connectTimeoutMs: number;
  readonly readTimeoutMs: number;
  readonly totalTimeoutMs: number;
  readonly maxResponseBytes: number;
  readonly maxRedirects: number;
  readonly resolve: Resolver;
  readonly dial: Dialer;
  readonly ca: SecureContextOptions['ca'];
}

/** `setTimeout` fires after 1 ms for any delay above 2^31 − 1, so no limit may be larger. */
const MAX_TIMER_MS = 2 ** 31 - 1;

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/** Headers the caller may not set: `safeFetch` owns the connection, the framing and the `Host`. */
const OWNED_HEADERS: readonly string[] = [
  'host',
  'connection',
  'keep-alive',
  'proxy-authorization',
  'proxy-authenticate',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'expect',
  'content-length',
  // Bodies are not decompressed here, so none may be asked for (and no decompression bomb gets past the size cap).
  'accept-encoding',
];

const CREDENTIAL_HEADERS: readonly string[] = ['authorization', 'cookie'];

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const NORMALIZED_METHODS = new Set(['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT']);
const REFUSED_METHODS = new Set(['CONNECT', 'TRACE', 'TRACK']);

function positive(name: string, value: number | undefined, fallback: number): number {
  const result = value ?? fallback;
  if (!Number.isFinite(result) || result <= 0 || result > MAX_TIMER_MS) {
    throw new RangeError(`safeFetch: ${name} must be a positive number up to ${MAX_TIMER_MS}`);
  }
  return result;
}

function toConfig(options: SafeFetchOptions): Config {
  const maxRedirects = options.maxRedirects ?? SAFE_FETCH_DEFAULTS.maxRedirects;
  if (!Number.isInteger(maxRedirects) || maxRedirects < 0 || maxRedirects > MAX_REDIRECTS) {
    throw new RangeError(`safeFetch: maxRedirects must be an integer from 0 to ${MAX_REDIRECTS}`);
  }
  return {
    connectTimeoutMs: positive(
      'connectTimeoutMs',
      options.connectTimeoutMs,
      SAFE_FETCH_DEFAULTS.connectTimeoutMs,
    ),
    readTimeoutMs: positive(
      'readTimeoutMs',
      options.readTimeoutMs,
      SAFE_FETCH_DEFAULTS.readTimeoutMs,
    ),
    totalTimeoutMs: positive(
      'totalTimeoutMs',
      options.totalTimeoutMs,
      SAFE_FETCH_DEFAULTS.totalTimeoutMs,
    ),
    maxResponseBytes: positive(
      'maxResponseBytes',
      options.maxResponseBytes,
      SAFE_FETCH_DEFAULTS.maxResponseBytes,
    ),
    maxRedirects,
    resolve: options.resolve ?? systemResolver,
    dial: options.dial ?? tcpDialer,
    ca: options.ca,
  };
}

function toMethod(method: string | undefined): string {
  const value = method ?? 'GET';
  if (!TOKEN.test(value))
    throw new SafeFetchError('invalid_request', 'The method is not a valid HTTP token');
  const upper = value.toUpperCase();
  if (REFUSED_METHODS.has(upper))
    throw new SafeFetchError('invalid_request', `The method ${upper} is not allowed`);
  return NORMALIZED_METHODS.has(upper) ? upper : value;
}

function toHeaders(init: SafeFetchInit['headers']): Headers {
  let headers: Headers;
  try {
    // `Headers` rejects invalid names and values (no CR/LF header injection).
    headers = new Headers(init as ConstructorParameters<typeof Headers>[0]);
  } catch {
    // No `cause`: the `Headers` error can quote the value, which may be a credential.
    throw new SafeFetchError('invalid_request', 'A request header is not valid');
  }
  for (const name of OWNED_HEADERS) headers.delete(name);
  return headers;
}

/** Every address must be public: one private record in the set refuses the host (no "pick the public one"). */
async function resolvePinned(
  config: Config,
  name: string,
  signal: AbortSignal,
): Promise<{ address: string; family: 4 | 6 }> {
  let records: readonly ResolvedAddress[];
  let timer: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;
  try {
    records = await Promise.race([
      config.resolve(name),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new SafeFetchError('connect_timeout', `Resolving ${name} took too long`, {
                host: name,
              }),
            ),
          config.connectTimeoutMs,
        );
        onAbort = () => reject(abortReason(signal));
        signal.addEventListener('abort', onAbort, { once: true });
      }),
    ]);
  } catch (error) {
    if (error instanceof SafeFetchError) throw error;
    throw new SafeFetchError('dns_failed', `Could not resolve ${name}`, {
      host: name,
      cause: error,
    });
  } finally {
    clearTimeout(timer);
    if (onAbort !== undefined) signal.removeEventListener('abort', onAbort);
  }

  if (records.length === 0)
    throw new SafeFetchError('dns_failed', `${name} has no address`, { host: name });
  let pinned: { address: string; family: 4 | 6 } | undefined;
  for (const { address } of records) {
    const family = isIP(address);
    if (family === 0)
      throw new SafeFetchError('dns_failed', `${name} resolved to a non-address`, { host: name });
    if (!isPublicAddress(address)) {
      throw new SafeFetchError(
        'address_not_allowed',
        `${name} resolves to an address that is not public`,
        {
          host: name,
        },
      );
    }
    pinned ??= { address, family: family === 4 ? 4 : 6 };
  }
  // `records` is not empty, so the loop set it.
  return pinned!;
}

type HopResult =
  | { readonly kind: 'redirect'; readonly status: number; readonly location: string }
  | {
      readonly kind: 'response';
      readonly status: number;
      readonly statusText: string;
      readonly rawHeaders: readonly string[];
      readonly body: Buffer;
    };

interface Hop {
  readonly url: URL;
  readonly host: CheckedHost;
  readonly method: string;
  readonly headers: Headers;
  readonly body: Buffer | undefined;
}

/** The reason `run` aborted its signal with (always a `SafeFetchError`), typed as one. */
function abortReason(signal: AbortSignal): SafeFetchError {
  const reason: unknown = signal.reason;
  return reason instanceof SafeFetchError
    ? reason
    : new SafeFetchError('aborted', 'The request was aborted', { cause: reason });
}

async function runHop(config: Config, hop: Hop, signal: AbortSignal): Promise<HopResult> {
  if (signal.aborted) throw abortReason(signal);
  const { url, host } = hop;
  const hostname = url.hostname;
  const pinned = host.kind === 'address' ? host : await resolvePinned(config, host.name, signal);
  const port = url.port === '' ? 443 : Number(url.port);

  if (signal.aborted) throw abortReason(signal);

  return new Promise<HopResult>((resolve, reject) => {
    let settled = false;
    let socket: TLSSocket | undefined;

    const connectTimer = setTimeout(
      () =>
        fail(
          new SafeFetchError('connect_timeout', `Connecting to ${hostname} took too long`, {
            host: hostname,
          }),
        ),
      config.connectTimeoutMs,
    );
    const onAbort = (): void => fail(abortReason(signal));
    signal.addEventListener('abort', onAbort, { once: true });

    function finish(): void {
      settled = true;
      clearTimeout(connectTimer);
      signal.removeEventListener('abort', onAbort);
      // `fail` only runs from timers and events, so `req` is always set by then.
      req.destroy();
      socket?.destroy();
    }
    function fail(error: unknown): void {
      if (settled) return;
      finish();
      reject(
        error instanceof SafeFetchError
          ? error
          : new SafeFetchError('connection_failed', `The request to ${hostname} failed`, {
              host: hostname,
              cause: error,
            }),
      );
    }
    function succeed(result: HopResult): void {
      if (settled) return;
      finish();
      resolve(result);
    }

    const headers: Record<string, string> = Object.fromEntries(hop.headers);
    headers['host'] = url.host;
    headers['connection'] = 'close';
    headers['accept-encoding'] = 'identity';
    if (hop.body !== undefined) headers['content-length'] = String(hop.body.length);

    const req = request({
      method: hop.method,
      path: `${url.pathname}${url.search}`,
      headers,
      setHost: false,
      // No `agent`: the connection below is the only one, made to the pinned address.
      createConnection: () => {
        const raw = config.dial({ address: pinned.address, family: pinned.family, port, hostname });
        // `on`, not `once`: a late second error after teardown must not go unhandled.
        raw.on('error', fail);
        socket = tlsConnect({
          socket: raw,
          // Certificate checked against the URL host; SNI only for names (never an IP literal).
          host: host.kind === 'name' ? host.name : pinned.address,
          ...(host.kind === 'name' ? { servername: host.name } : {}),
          ca: config.ca,
          rejectUnauthorized: true,
          minVersion: 'TLSv1.2',
          ALPNProtocols: ['http/1.1'],
        });
        socket.on('error', fail);
        socket.once('secureConnect', () => {
          clearTimeout(connectTimer);
          socket?.setTimeout(config.readTimeoutMs, () =>
            fail(
              new SafeFetchError('read_timeout', `${hostname} stopped sending`, { host: hostname }),
            ),
          );
        });
        return socket;
      },
    });

    req.on('error', fail);
    req.once('response', (res: IncomingMessage) => {
      const status = res.statusCode ?? 0;
      const location = res.headers.location;
      if (REDIRECT_STATUSES.has(status) && location !== undefined) {
        // The redirect body is not read.
        succeed({ kind: 'redirect', status, location });
        return;
      }
      const tooLarge = (): void =>
        fail(
          new SafeFetchError(
            'response_too_large',
            `The response from ${hostname} is larger than allowed`,
            {
              host: hostname,
            },
          ),
        );
      // HEAD, 204 and 304 declare the length of a body they do not send.
      const bodyless = hop.method === 'HEAD' || status === 204 || status === 304;
      const declared = Number(res.headers['content-length']);
      if (!bodyless && Number.isFinite(declared) && declared > config.maxResponseBytes) {
        tooLarge();
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > config.maxResponseBytes) tooLarge();
        else chunks.push(chunk);
      });
      res.on('error', fail);
      res.once('end', () =>
        succeed({
          kind: 'response',
          status,
          statusText: res.statusMessage ?? '',
          rawHeaders: res.rawHeaders,
          body: Buffer.concat(chunks, size),
        }),
      );
      res.once('close', () => {
        if (!res.complete) {
          fail(
            new SafeFetchError('connection_failed', `${hostname} closed the connection early`, {
              host: hostname,
            }),
          );
        }
      });
    });
    req.end(hop.body);
  });
}

function toResponse(
  result: Extract<HopResult, { kind: 'response' }>,
  url: URL,
  redirected: boolean,
): SafeResponse {
  const headers = new Headers();
  try {
    for (let i = 0; i + 1 < result.rawHeaders.length; i += 2) {
      headers.append(result.rawHeaders[i]!, result.rawHeaders[i + 1]!);
    }
  } catch {
    // No `cause`: it would quote the header value.
    throw new SafeFetchError('bad_response', `${url.hostname} sent an invalid header`, {
      host: url.hostname,
    });
  }
  const body = new Uint8Array(result.body.buffer, result.body.byteOffset, result.body.byteLength);
  return {
    status: result.status,
    statusText: result.statusText,
    ok: result.status >= 200 && result.status <= 299,
    headers,
    url: url.href,
    redirected,
    body,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

/** The method and body of the next hop (Fetch standard, "HTTP-redirect fetch" step 12). */
function redirectedMethod(status: number, method: string): 'keep' | 'get' {
  if (status === 303 && method !== 'GET' && method !== 'HEAD') return 'get';
  if ((status === 301 || status === 302) && method === 'POST') return 'get';
  return 'keep';
}

async function run(
  config: Config,
  input: string | URL,
  init: SafeFetchInit,
): Promise<SafeResponse> {
  let target = checkUrl(input);
  let method = toMethod(init.method);
  const headers = toHeaders(init.headers);
  let body = init.body === undefined ? undefined : Buffer.from(init.body);
  if (body !== undefined && (method === 'GET' || method === 'HEAD')) {
    throw new SafeFetchError('invalid_request', `A ${method} request cannot have a body`);
  }
  const credentials = [
    ...CREDENTIAL_HEADERS,
    ...(init.credentialHeaders ?? []).map((name) => name.toLowerCase()),
  ];

  if (init.signal?.aborted)
    throw new SafeFetchError('aborted', 'The request was aborted', { cause: init.signal.reason });
  const controller = new AbortController();
  const totalTimer = setTimeout(
    () => controller.abort(new SafeFetchError('total_timeout', 'The request took too long')),
    config.totalTimeoutMs,
  );
  const onCallerAbort = (): void =>
    controller.abort(
      new SafeFetchError('aborted', 'The request was aborted', { cause: init.signal?.reason }),
    );
  init.signal?.addEventListener('abort', onCallerAbort, { once: true });

  try {
    for (let redirects = 0; ; redirects += 1) {
      const result = await runHop(config, { ...target, method, headers, body }, controller.signal);
      if (result.kind === 'response') return toResponse(result, target.url, redirects > 0);

      if (redirects >= config.maxRedirects) {
        throw new SafeFetchError(
          'too_many_redirects',
          `More than ${config.maxRedirects} redirects`,
          {
            host: target.url.hostname,
          },
        );
      }
      const next = checkUrl(result.location, target.url);
      if (next.url.origin !== target.url.origin) {
        for (const name of credentials) headers.delete(name);
      }
      if (redirectedMethod(result.status, method) === 'get') {
        method = 'GET';
        body = undefined;
        for (const name of [
          'content-type',
          'content-encoding',
          'content-language',
          'content-location',
        ]) {
          headers.delete(name);
        }
      }
      target = next;
    }
  } finally {
    clearTimeout(totalTimer);
    init.signal?.removeEventListener('abort', onCallerAbort);
  }
}

/** A `safeFetch` with its own limits (and, in tests, its own resolver, dialler and CA). */
export function createSafeFetch(options: SafeFetchOptions = {}): SafeFetch {
  const config = toConfig(options);
  return async (input, init = {}) => run(config, input, init);
}

/** `safeFetch` with the default limits, the system resolver and the system CA roots. */
export const safeFetch: SafeFetch = createSafeFetch();
