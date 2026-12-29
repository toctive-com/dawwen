// SPDX-License-Identifier: AGPL-3.0-only
// The object store is down for a while: everything that does not need it goes on (sign-in, sync, jobs, Postgres),
// and when it is back the objects written before are all there (06-quality §2.1, 02-architecture §3.5).
import { s3 } from '../objects.ts';
import { ApiProbe, objectStoreAnswers, tryWriteMark } from '../probes.ts';
import type { Scenario } from '../scenario.ts';
import { holdsFor, waitFor } from '../wait.ts';
import { expectRecovered } from './recovery.ts';

/** A refused connection is told at once; anything slower is a client that would hang an upload. */
export const FAST_FAILURE_MS = 2000;

/** Long enough for pools and health checks to notice, short enough for a nightly run. */
const OUTAGE_MS = 30_000;

export const objectStoreOutage: Scenario = {
  name: 'objectstore-outage',
  title: 'The object store is down',
  covers: ['06-quality §2.1', 'T0.6-14'],
  async run(context) {
    const { stack, clock } = context;
    const key = `chaos/${String(clock.now())}.txt`;
    const body = 'دوّن قبل الانقطاع';
    context.require(
      'an object is stored before the outage',
      s3(stack, 'PUT', key, body).status === 200,
    );
    stack.stop('objectstore');
    // Asked through the S3 API, so a probe that could not run does not pass for a store that is gone.
    const gone = s3(stack, 'GET', key);
    context.check(
      'the store is really gone',
      gone.failure === 'refused' || gone.failure === 'timeout',
      gone.failure,
    );
    const write = s3(stack, 'PUT', `${key}.during`, 'x');
    context.check(
      'a write to the store fails rather than hangs',
      write.failure === 'refused' && write.ms < FAST_FAILURE_MS,
      `${write.failure ?? write.status}, ${write.ms} ms`,
    );
    const api = new ApiProbe(stack, clock);
    try {
      const checks = await holdsFor(
        async () => tryWriteMark(stack, 'during object outage') && (await api.serves()),
        {
          what: 'Postgres and the API keep serving',
          timeoutMs: OUTAGE_MS,
          intervalMs: 0,
          clock,
        },
      );
      context.check('Postgres and the API keep serving while it is down', true, `${checks} checks`);
    } catch (error) {
      context.check(
        'Postgres and the API keep serving while it is down',
        false,
        error instanceof Error ? error.message : String(error),
      );
    }
    await expectRecovered(context, 'while the object store is down');
    stack.start('objectstore');
    const { ms } = await waitFor(
      () => stack.health('objectstore') === 'healthy' && objectStoreAnswers(stack),
      {
        what: 'the object store back',
        timeoutMs: 60_000,
        clock,
      },
    );
    context.check('the object store is back', true, `${Math.round(ms / 1000)} s`);
    const read = s3(stack, 'GET', key);
    context.check(
      'the object written before the outage reads back whole',
      read.status === 200 && read.body === body,
    );
    context.check(
      'a new object can be written again',
      s3(stack, 'PUT', `${key}.after`, 'x').status === 200,
    );
    context.gap(
      'a capture uploaded during the outage is kept on the device and retried (F1.2 upload route, M1)',
    );
    context.gap('the object-store-down alert fires (F0.8 telemetry stack, T0.8-04)');
  },
};
