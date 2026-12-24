// SPDX-License-Identifier: AGPL-3.0-only
// The cross-tenant route fuzz harness (F0.4 AC 3, T0.4-11; 06-quality §1 "Security"). It lists every route of the app
// from Nest's own metadata, so a new route is found without being named here, and attacks each one as another tenant.
// How to register a route: docs/auth.md, "Security test suites".
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { TABLES } from '@dawwen/db';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer } from '@nestjs/core';
import { SignJWT, UnsecuredJWT } from 'jose';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { ALLOW_PROBE } from '../../auth/probe.guard.js';
import { SessionGuard } from '../../auth/session.guard.js';
import type { SessionTokens } from '../../auth/sessions.js';
import { type Covered, STEP_UP } from '../../auth/step-up.guard.js';
import type { TokenKeys } from '../../auth/keys.js';

/** A route as the app serves it. */
export interface Route {
  /** `POST /v1/sync/upload`: the key of its fixture in `ROUTE_FIXTURES`. */
  key: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** With Fastify's parameters, such as `/v1/items/:id`. */
  path: string;
  /** Behind `SessionGuard` (directly or through `@StepUp`). */
  session: boolean;
  /** Has `@AllowProbe()`. */
  probe: boolean;
  stepUp: Covered | undefined;
}

const METHODS: Partial<Record<RequestMethod, Route['method']>> = {
  [RequestMethod.GET]: 'GET',
  [RequestMethod.POST]: 'POST',
  [RequestMethod.PUT]: 'PUT',
  [RequestMethod.PATCH]: 'PATCH',
  [RequestMethod.DELETE]: 'DELETE',
};

const join = (...parts: string[]) =>
  `/${parts
    .flatMap((part) => part.split('/'))
    .filter(Boolean)
    .join('/')}`;

/**
 * Every route of every controller, from the metadata that Nest routes by. The global prefix is found by asking Fastify,
 * so the exclusions of `createApp` are not copied here.
 */
export function discoverRoutes(app: NestFastifyApplication): Route[] {
  const fastify = app.getHttpAdapter().getInstance();
  const routes: Route[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      if (typeof metatype !== 'function') continue;
      const controller = metatype as abstract new (...args: never[]) => unknown;
      const bases = [Reflect.getMetadata(PATH_METADATA, controller) as string | string[]].flat();
      const classGuards = (Reflect.getMetadata(GUARDS_METADATA, controller) ?? []) as unknown[];
      const prototype = controller.prototype as Record<string, unknown>;
      for (const name of methodNames(prototype)) {
        const handler = prototype[name];
        if (typeof handler !== 'function') continue;
        const paths = Reflect.getMetadata(PATH_METADATA, handler) as string | string[] | undefined;
        if (paths === undefined) continue;
        const method = METHODS[Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod];
        if (!method)
          throw new Error(`${controller.name}.${name}: a method the harness cannot send`);
        const guards = [
          ...classGuards,
          ...((Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[]),
        ];
        for (const base of bases) {
          for (const path of [paths].flat()) {
            const bare = join(base, path);
            const served = [join('v1', bare), bare].find((url) =>
              fastify.hasRoute({ method, url }),
            );
            if (!served) throw new Error(`${method} ${bare}: listed by Nest, unknown to Fastify`);
            routes.push({
              key: `${method} ${served}`,
              method,
              path: served,
              session: guards.some(isSessionGuard),
              probe: Reflect.getMetadata(ALLOW_PROBE, handler) === true,
              stepUp: Reflect.getMetadata(STEP_UP, handler) as Covered | undefined,
            });
          }
        }
      }
    }
  }
  return routes.sort((a, b) => a.key.localeCompare(b.key));
}

/** The methods of a controller and of the classes it extends, as Nest's own scanner walks them. */
function methodNames(prototype: object): string[] {
  const names = new Set<string>();
  for (
    let current: object | null = prototype;
    current && current !== Object.prototype;
    current = Object.getPrototypeOf(current) as object | null
  ) {
    for (const name of Object.getOwnPropertyNames(current))
      if (name !== 'constructor') names.add(name);
  }
  return [...names];
}

/** `SessionGuard` itself, a class that extends it, or an instance of either. */
const isSessionGuard = (guard: unknown): boolean =>
  guard === SessionGuard ||
  guard instanceof SessionGuard ||
  (typeof guard === 'function' && guard.prototype instanceof SessionGuard);

/**
 * Every route Fastify serves (from `AuthStack.served`) that Nest's metadata did not yield: a plugin's route, or one
 * registered on Fastify directly. The suite needs this to be empty, or those routes would escape it.
 */
export const undiscovered = (served: readonly string[], routes: readonly Route[]): string[] =>
  served.filter((key) => !routes.some((route) => route.key === key));

/** One side of an attack: a tenant with a signed-in device. */
export interface Party {
  tenant: string;
  user: string;
  email: string;
  session: SessionTokens;
}

/** What a fixture builds a request from. */
export interface World {
  /** Whose data must not leak or change. */
  victim: Party;
  /** Who sends every request, with a valid session of its own tenant. */
  attacker: Party;
  /** Every `id` of every row of the victim's tenant, read from the database. */
  victimIds: readonly string[];
  /** Text of the victim's rows, such as a workspace name, that no answer to the attacker may contain. */
  canaries: readonly string[];
  /** Asks for a sign-in mail for the party and returns its code and the nonce of the request. */
  signInCode: (party: Party) => Promise<{ code: string; nonce: string }>;
}

export interface AttackRequest {
  /** Values of the `:name` parameters of the path. */
  params?: Record<string, string>;
  query?: Record<string, string>;
  payload?: unknown;
  headers?: Record<string, string>;
}

export interface RouteFixture {
  /**
   * `session`: needs a signed-in device; the harness also checks every way of being refused (no token, a PowerSync
   * token, forged tokens, the probe credential). `public`: works without a session, which `why` must justify.
   */
  access: 'session' | 'public';
  why?: string;
  /** The attacker's request that names the victim's things wherever the route takes an id. */
  attack(world: World): AttackRequest | Promise<AttackRequest>;
  /**
   * The answers the attack may get. Default: 404 (AC 3). A route that answers a foreign id in the body of a 200, such as
   * an upload with one outcome per command, lists 200 and proves the refusal with the no-leak and no-change checks.
   */
  answers?: readonly number[];
  /**
   * Why this route may answer a victim's id differently from an unknown id. Without it, the answer to each id of the
   * victim must equal the answer to a fresh random id (status and body, ids aside), so the route is no existence oracle.
   * With it, only the status must be equal.
   */
  oracle?: string;
}

/** A variant of the attack and, when it names one id of the victim, the same request with a fresh random id instead. */
export interface Variant {
  request: AttackRequest;
  control?: AttackRequest;
}

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const ANY_UUID = /[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/gi;

/** An answer with its ids blanked, to compare the answer to a victim's id with the answer to an unknown one. */
export const withoutIds = (body: string): string => body.replace(ANY_UUID, '<id>');

/**
 * The attack itself and its variants: every UUID of the body, the query or the path replaced by each id of the victim,
 * and the victim's tenant, user and device added as fields, as a client that tries to choose its tenant would.
 */
export function variantsOf(request: AttackRequest, world: World): Variant[] {
  const targets = [...new Set([world.victim.tenant, world.victim.user, ...world.victimIds])];
  const variants: Variant[] = [{ request }];
  const slots = countUuids(request);
  for (let slot = 0; slot < slots; slot += 1) {
    for (const id of targets) {
      variants.push({
        request: replaceUuid(request, slot, id),
        control: replaceUuid(request, slot, randomUUID()),
      });
    }
  }
  if (isRecord(request.payload)) {
    variants.push({
      request: {
        ...request,
        payload: {
          ...request.payload,
          tenant_id: world.victim.tenant,
          user_id: world.victim.user,
          device_id: world.victim.session.device_id,
        },
      },
    });
  }
  return variants;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function countUuids(value: unknown): number {
  if (typeof value === 'string') return UUID.test(value) ? 1 : 0;
  if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + countUuids(item), 0);
  if (isRecord(value))
    return Object.values(value).reduce<number>((sum, item) => sum + countUuids(item), 0);
  return 0;
}

/** A copy with the `slot`-th UUID (depth first) replaced by `id`. */
function replaceUuid<T>(value: T, slot: number, id: string): T {
  let seen = -1;
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string' && UUID.test(node)) {
      seen += 1;
      return seen === slot ? id : node;
    }
    if (Array.isArray(node)) return node.map(walk);
    if (isRecord(node))
      return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]));
    return node;
  };
  return walk(value) as T;
}

/** Fills `:name` parameters; a parameter the fixture left out gets the victim's tenant id, a foreign id in any case. */
export function urlOf(route: Route, request: AttackRequest, world: World): string {
  const path = route.path.replace(/:(\w+)/g, (_, name: string) =>
    encodeURIComponent(request.params?.[name] ?? world.victim.tenant),
  );
  const query = new URLSearchParams(request.query ?? {}).toString();
  return query ? `${path}?${query}` : path;
}

/** Every row of a tenant, table by table, to prove that a request changed none. */
export async function tenantSnapshot(owner: NodePgDatabase, tenant: string): Promise<string> {
  const hash = createHash('sha256');
  for (const name of Object.keys(TABLES).sort()) {
    const column = sql.identifier(name === 'tenants' ? 'id' : 'tenant_id');
    const { rows } = await owner.execute<{ row: string }>(
      sql`SELECT to_jsonb(t)::text AS row FROM ${sql.identifier(name)} t WHERE ${column} = ${tenant} ORDER BY 1`,
    );
    hash.update(`${name}\n${rows.map(({ row }) => row).join('\n')}\n`);
  }
  return hash.digest('hex');
}

/** Every id of every table of the tenant: what the attacker must not reach, and what an answer must not contain. */
export async function idsOf(owner: NodePgDatabase, tenant: string): Promise<string[]> {
  const ids: string[] = [];
  for (const name of Object.keys(TABLES).sort()) {
    if (name === 'tenants') continue;
    const { rows: columns } = await owner.execute<{ exists: boolean }>(
      sql`SELECT EXISTS (SELECT FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${name} AND column_name = 'id' AND data_type = 'uuid') AS exists`,
    );
    if (!columns[0]?.exists) continue;
    const { rows } = await owner.execute<{ id: string }>(
      sql`SELECT id::text AS id FROM ${sql.identifier(name)} WHERE tenant_id = ${tenant} ORDER BY 1`,
    );
    ids.push(...rows.map(({ id }) => id));
  }
  return ids;
}

/**
 * What a response must not contain: the victim's ids and email, except values that the request itself sent (an echo
 * of the attacker's own input is not a leak).
 */
export function leaksIn(body: string, request: AttackRequest, world: World): string[] {
  const sent = JSON.stringify(request).toLowerCase();
  const secrets = [
    world.victim.tenant,
    world.victim.user,
    world.victim.email,
    ...world.victimIds,
    ...world.canaries,
  ];
  const lower = body.toLowerCase();
  return [...new Set(secrets)].filter(
    (secret) => lower.includes(secret.toLowerCase()) && !sent.includes(secret.toLowerCase()),
  );
}

/** Tokens that every session route must refuse with 401, each named for the report. */
export async function refusedTokens(
  keys: TokenKeys,
  world: World,
  now: Date,
): Promise<[string, string][]> {
  const { attacker, victim } = world;
  const own = {
    sub: attacker.user,
    tenant_id: attacker.tenant,
    device_id: attacker.session.device_id,
  };
  const iat = Math.floor(now.getTime() / 1000);
  const claims = { tenant_id: own.tenant_id, device_id: own.device_id };
  const kid = keys.jwks.keys[0]?.kid ?? '';
  const { privateKey: stranger } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicPem = JSON.stringify(keys.jwks.keys[0]);
  const base = (token: SignJWT) =>
    token
      .setSubject(own.sub)
      .setAudience('api')
      .setIssuedAt(iat)
      .setExpirationTime(iat + 600);
  return [
    ['[F0.4-AC10] a PowerSync token', await keys.sign('powersync', own, now)],
    ['an expired token', await keys.sign('api', own, new Date(now.getTime() - 11 * 60_000))],
    [
      'an unknown kid',
      await base(new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'unknown' })).sign(
        stranger,
      ),
    ],
    [
      'a known kid signed by another key',
      await base(new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid })).sign(stranger),
    ],
    [
      'alg none',
      new UnsecuredJWT(claims)
        .setSubject(own.sub)
        .setAudience('api')
        .setIssuedAt(iat)
        .setExpirationTime(iat + 600)
        .encode(),
    ],
    [
      'HS256 keyed with the public key',
      await base(new SignJWT(claims).setProtectedHeader({ alg: 'HS256', kid })).sign(
        new TextEncoder().encode(publicPem),
      ),
    ],
    // Signed by the real key, as a bug that mixes claims would: the device must belong to the user and tenant.
    [
      "the victim's tenant with the attacker's device",
      await keys.sign('api', { ...own, tenant_id: victim.tenant }, now),
    ],
    [
      "the victim's user and tenant with the attacker's device",
      await keys.sign('api', { ...own, sub: victim.user, tenant_id: victim.tenant }, now),
    ],
    [
      "another user with the attacker's device and tenant",
      await keys.sign('api', { ...own, sub: victim.user }, now),
    ],
    [
      "the attacker's tenant with the victim's device",
      await keys.sign('api', { ...own, device_id: victim.session.device_id }, now),
    ],
  ];
}
