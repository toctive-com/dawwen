// SPDX-License-Identifier: AGPL-3.0-only
// The cross-tenant route fuzz suite (F0.4 AC 3 and AC 10, T0.4-11; 02-architecture §9.2, 06-quality §1). Every route of
// the app, found from Nest's metadata, is attacked by tenant B with tenant A's ids; nothing of A may leak or change.
// A route without an entry in `testing/routes.ts` fails the first test. How to extend: docs/auth.md.
import { type Database, itemSearchVector, schema, withNameNorm } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { DeviceSession } from '@dawwen/core';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { runAdmin } from '../auth/admin.js';
import { createMemoryPushes } from '../auth/push.js';
import { createHasher } from '../auth/secrets.js';
import { CurrentDevice, SessionGuard } from '../auth/session.guard.js';
import { SessionService, type SessionTokens } from '../auth/sessions.js';
import { StepUp } from '../auth/step-up.guard.js';
import { A, addUser, type AuthStack, B, startAuthStack } from '../auth/testing/stack.js';
import { DATABASE } from '../database/database.module.js';
import { ApiError } from '../problem/api-error.js';
import {
  type AttackRequest,
  discoverRoutes,
  idsOf,
  leaksIn,
  type Party,
  refusedTokens,
  type Route,
  type RouteFixture,
  tenantSnapshot,
  undiscovered,
  urlOf,
  variantsOf,
  withoutIds,
  type World,
} from './testing/fuzz.js';
import { ROUTE_FIXTURES } from './testing/routes.js';

/**
 * How a feature route looks to the harness: a tenant-scoped read by id that answers 404 for a foreign id (AC 3), and
 * covered actions of each step-up rule. Only this suite mounts it.
 */
@Controller('test-fuzz')
class ExampleController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('workspaces/:id')
  @UseGuards(SessionGuard)
  async workspace(
    @CurrentDevice() { tenantId }: DeviceSession,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const [row] = await this.db.withTenant({ tenantId }, (tx) =>
      tx
        .select({ id: schema.workspaces.id, name: schema.workspaces.name })
        .from(schema.workspaces)
        .where(eq(schema.workspaces.id, id)),
    );
    if (!row) throw new ApiError('E_NOT_FOUND');
    return row;
  }

  @Post('one')
  @HttpCode(204)
  @StepUp(1, 'test.one')
  one(): void {}

  @Post('two')
  @HttpCode(204)
  @StepUp(2, 'test.two')
  two(): void {}

  @Post('adaptive')
  @HttpCode(204)
  @StepUp('adaptive', 'test.adaptive')
  adaptive(): void {}
}

/** The routes of `ExampleController`, registered the way a feature registers its own in `testing/routes.ts`. */
const EXAMPLE_FIXTURES: Record<string, RouteFixture> = {
  'GET /v1/test-fuzz/workspaces/:id': {
    access: 'session',
    attack: ({ victimIds }) => ({ params: { id: victimIds[0] ?? '' } }),
    answers: [404],
  },
  'POST /v1/test-fuzz/one': { access: 'session', attack: () => ({}), answers: [403] },
  'POST /v1/test-fuzz/two': { access: 'session', attack: () => ({}), answers: [403] },
  'POST /v1/test-fuzz/adaptive': { access: 'session', attack: () => ({}), answers: [403] },
};

const FIXTURES: Record<string, RouteFixture> = { ...ROUTE_FIXTURES, ...EXAMPLE_FIXTURES };
/** The synthetic tenant of the probe credential (06-quality §2.7.1, T0.4-16). */
const PROBE = { tenant: testId(301), user: testId(302), email: 'probe-fuzz@example.com' };

const pushes = createMemoryPushes();
let stack: AuthStack;
let routes: Route[];
let world: World;
let probeToken = '';
let addresses = 0;
const newIp = () => `198.51.100.${(addresses = (addresses % 250) + 1)}`;

async function signIn(who: typeof A, platform: 'ios' | 'web'): Promise<SessionTokens> {
  const sessions = stack.app.get(SessionService);
  const formFactor = platform === 'ios' ? 'phone' : 'web';
  const { tokens } = await stack.db.withTenant({ tenantId: who.tenant }, (tx) =>
    sessions.start(
      tx,
      {
        tenantId: who.tenant,
        userId: who.user,
        device: { platform, form_factor: formFactor, locale: 'en' },
        method: 'magic_link',
      },
      { ip: newIp(), userAgent: 'test' },
    ),
  );
  return tokens;
}

async function signInCode(party: Party): Promise<{ code: string; nonce: string }> {
  const asked = await stack.app.inject({
    method: 'POST',
    url: '/v1/auth/magic-link',
    payload: { email: party.email },
    remoteAddress: newIp(),
  });
  const { nonce } = asked.json<{ nonce: string }>();
  const text = stack.mailer.sent.findLast(({ to }) => to === party.email)?.text ?? '';
  return { code: /\b(\d{6})\b/.exec(text)?.[1] ?? '', nonce };
}

beforeAll(async () => {
  stack = await startAuthStack({ pushes }, { testControllers: [ExampleController] });
  routes = discoverRoutes(stack.app);
  const victim: Party = { ...A, session: await signIn(A, 'ios') };
  const attacker: Party = { ...B, session: await signIn(B, 'web') };
  // Something of the victim behind every kind of id: a workspace, an item and an uploaded command.
  await stack.owner.insert(schema.workspaces).values(
    withNameNorm({
      id: testId(150),
      tenant_id: A.tenant,
      name: 'victim-workspace',
      kind: 'business',
      sort_key: 'a0',
      created_by: { kind: 'system' },
    }),
  );
  // Indexed for search as the Repo writes it, so that a search could find its words.
  await stack.owner.insert(schema.items).values({
    id: testId(152),
    tenant_id: A.tenant,
    workspace_id: testId(150),
    type: 'note',
    title: 'victim-item-title',
    title_norm: 'victim-item-title',
    search_norm: sql`${itemSearchVector({ title: 'victim-item-title', body: '', tags: [], people: [] })}::tsvector`,
    sort_key: 'a0',
    created_by: { kind: 'system' },
  });
  const uploaded = await stack.app.inject({
    method: 'POST',
    url: '/v1/sync/upload',
    headers: { authorization: `Bearer ${victim.session.access_token}`, 'x-dawwen-build': 'ios-1' },
    payload: {
      sent_at: '2026-12-23T09:30:00.000Z',
      commands: [
        {
          id: testId(151),
          name: 'settings.update',
          v: 1,
          args: { group: 'general', patch: { numerals: 'arab' } },
          client_seq: 1,
          issued_at: '2026-12-23T09:00:00.000Z',
          device_id: victim.session.device_id,
          build_id: 'ios-1',
        },
      ],
    },
  });
  expect(uploaded.statusCode).toBe(200);
  await stack.owner
    .update(schema.users)
    .set({ display_name: 'victim-display-name' })
    .where(eq(schema.users.id, A.user));
  // The workspace first, so that `victimIds[0]` is an id that a feature route would look up.
  const ids = await idsOf(stack.owner, A.tenant);
  world = {
    victim,
    attacker,
    victimIds: [testId(150), ...ids.filter((id) => id !== testId(150))],
    canaries: ['victim-workspace', 'victim-display-name', 'victim-item-title'],
    signInCode,
  };

  await stack.owner
    .insert(schema.tenants)
    .values({ id: PROBE.tenant, name: 'probe', synthetic: true });
  await addUser(stack.owner, PROBE.tenant, PROBE.user, PROBE.email);
  const printed: string[] = [];
  await runAdmin(['admin:probe-credential', '--tenant', PROBE.tenant], {
    db: stack.db,
    hasher: createHasher(stack.hashKey),
    clock: () => stack.clock.now(),
    print: (line) => printed.push(line),
  });
  probeToken = /(dwp_[\w-]{43})/.exec(printed.join('\n'))?.[1] ?? '';
  expect(probeToken).not.toBe('');
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

const send = (route: Route, request: AttackRequest, authorization?: string) =>
  stack.app.inject({
    method: route.method,
    url: urlOf(route, request, world),
    headers: { ...request.headers, ...(authorization && { authorization }) },
    remoteAddress: newIp(),
    ...(route.method !== 'GET' && { payload: request.payload ?? {} }),
  });

/** What went out to the victim: mails to the address and pushes to its devices. */
const victimReach = () => ({
  mails: stack.mailer.sent.filter(({ to }) => to === world.victim.email).length,
  pushes: pushes.sent.filter(({ deviceIds }) => deviceIds.includes(world.victim.session.device_id))
    .length,
});

const routeOf = (key: string): Route => {
  const route = routes.find((candidate) => candidate.key === key);
  if (!route) throw new Error(`${key}: not served`);
  return route;
};

test('[F0.4-AC3] every route of the app has a fixture, and every fixture a route', () => {
  expect(routes.map(({ key }) => key)).toEqual(Object.keys(FIXTURES).sort());
});

test('[F0.4-AC3] Fastify serves no route that the harness did not discover', () => {
  // `OPTIONS *` is the CORS preflight of @fastify/cors: it answers headers only, from corsOf() (cors.test.ts).
  expect(undiscovered(stack.served, routes)).toEqual([]);
  expect(stack.served.length).toBe(routes.length);
});

test('[F0.4-AC3] a route without a session says why, and no route needs a session it does not check', () => {
  for (const route of routes) {
    const fixture = FIXTURES[route.key];
    expect(fixture?.access, route.key).toBe(route.session ? 'session' : 'public');
    if (fixture?.access === 'public') expect(fixture.why, route.key).toMatch(/^.{20,}$/);
  }
});

describe.each(Object.keys(FIXTURES).sort())('%s', (key) => {
  const fixture = FIXTURES[key] as RouteFixture;

  test.runIf(fixture.access === 'session')(
    '[F0.4-AC10] no token, a PowerSync token and forged or mixed tokens are 401',
    async () => {
      const route = routeOf(key);
      const request = await fixture.attack(world);
      const none = await send(route, request);
      expect(none.statusCode).toBe(401);
      for (const [name, token] of await refusedTokens(stack.keys, world, stack.clock.now())) {
        const response = await send(route, request, `Bearer ${token}`);
        expect(response.statusCode, name).toBe(401);
        expect(response.json<{ code: string }>().code, name).toBe('E_UNAUTHENTICATED');
      }
    },
  );

  test('the probe credential works only where it is allowed', async () => {
    const route = routeOf(key);
    const before = await tenantSnapshot(stack.owner, A.tenant);
    const response = await send(route, await fixture.attack(world), `Bearer ${probeToken}`);
    if (route.probe) expect([401, 403]).not.toContain(response.statusCode);
    else expect(response.statusCode).toBe(403);
    expect(leaksIn(response.body, {}, world)).toEqual([]);
    expect(await tenantSnapshot(stack.owner, A.tenant)).toBe(before);
  });

  test("[F0.4-AC3] tenant B naming tenant A's ids leaks and changes nothing", async () => {
    const route = routeOf(key);
    const before = await tenantSnapshot(stack.owner, A.tenant);
    const authorization =
      fixture.access === 'session' ? `Bearer ${world.attacker.session.access_token}` : undefined;
    const base = await fixture.attack(world);
    const answers = fixture.answers ?? [404];
    const reached = victimReach();
    for (const [n, { request, control }] of variantsOf(base, world).entries()) {
      // The unknown id first: on a route that writes, the victim's id then meets the same state.
      const unknown = control && (await send(route, control, authorization));
      const response = await send(route, request, authorization);
      const where = `variant ${n}: ${JSON.stringify(request)}`;
      // The attack as written gets its declared answer; a variant may also be refused as malformed.
      if (n === 0) expect(answers, where).toContain(response.statusCode);
      else expect([...answers, 400, 401, 404], where).toContain(response.statusCode);
      expect(
        leaksIn(response.body + JSON.stringify(response.headers), request, world),
        where,
      ).toEqual([]);
      // A victim's id is answered like an id that exists nowhere: no existence oracle.
      if (unknown) {
        expect(response.statusCode, where).toBe(unknown.statusCode);
        if (!fixture.oracle)
          expect(withoutIds(response.body), where).toBe(withoutIds(unknown.body));
      }
    }
    expect(await tenantSnapshot(stack.owner, A.tenant)).toBe(before);
    // Nothing reached the victim either: no mail to the address, no push to the devices.
    expect(victimReach()).toEqual(reached);
  });
});

describe('[F0.4-AC13] every covered route (02-architecture §4.2)', () => {
  let people = 0;
  /** A user of the attacker's tenant with one web device, so no earlier proof or device counts. */
  async function freshWebUser(): Promise<{ session: SessionTokens; email: string }> {
    people += 1;
    const person = { ...B, user: testId(2500 + people), email: `fuzz-step-${people}@example.com` };
    await addUser(stack.owner, B.tenant, person.user, person.email);
    return { session: await signIn(person, 'web'), email: person.email };
  }
  async function proveByEmail(session: SessionTokens, email: string): Promise<void> {
    const authorization = `Bearer ${session.access_token}`;
    const post = (url: string, payload: object) =>
      stack.app.inject({
        method: 'POST',
        url,
        payload,
        headers: { authorization },
        remoteAddress: newIp(),
      });
    expect((await post('/v1/auth/step-up/email', {})).statusCode).toBe(204);
    const text = stack.mailer.sent.findLast(({ to }) => to === email)?.text ?? '';
    const code = /Confirmation code: (\d{6})/.exec(text)?.[1] ?? '';
    expect((await post('/v1/auth/step-up/email/verify', { code })).statusCode).toBe(200);
  }

  test('needs a fresh proof, and an email code is refused on every Level 2 route', async () => {
    const covered = routes.filter(({ stepUp }) => stepUp);
    expect(covered.length).toBeGreaterThan(0);
    for (const route of covered) {
      const fixture = FIXTURES[route.key] as RouteFixture;
      const request = await fixture.attack(world);
      const { session, email } = await freshWebUser();
      const authorization = `Bearer ${session.access_token}`;
      const without = await send(route, request, authorization);
      expect(without.statusCode, route.key).toBe(403);
      expect(without.json(), route.key).toMatchObject({ code: 'E_STEP_UP_REQUIRED' });

      await proveByEmail(session, email);
      const withCode = await send(route, request, authorization);
      if (route.stepUp?.rule === 2) {
        expect(withCode.json(), route.key).toMatchObject({
          code: 'E_STEP_UP_REQUIRED',
          step_up: { level: 2 },
        });
      } else expect(withCode.statusCode, route.key).not.toBe(403);

      // The proof lasts 5 minutes.
      stack.clock.advance({ minutes: 5, seconds: 1 });
      expect((await send(route, request, authorization)).statusCode, route.key).toBe(403);
    }
  });
});
