// SPDX-License-Identifier: AGPL-3.0-only
// The network to Postgres and to the object store drops and returns, again and again: connections hang rather than
// fail fast, which is what a lost route does. Nothing may crash, and everything works again afterwards
// (06-quality §2.1; E1 F1.2 network flapping).
import { s3 } from '../objects.ts';
import { apiAlive, restartCounts } from '../probes.ts';
import type { Scenario } from '../scenario.ts';
import { expectRecovered } from './recovery.ts';

const CYCLES = 5;
const DOWN_MS = 4000;
const UP_MS = 3000;
const SERVICES = ['api', 'worker', 'powersync', 'postgres', 'objectstore'] as const;

export const networkFlapping: Scenario = {
  name: 'network-flapping',
  title: 'The network to Postgres and the object store flaps',
  covers: ['06-quality §2.1', 'E1 F1.2', 'T0.6-14'],
  async run(context) {
    const { stack, clock } = context;
    const before = restartCounts(stack, SERVICES);
    let alive = 0;
    let probes = 0;
    for (const target of ['postgres', 'objectstore'] as const) {
      for (let cycle = 1; cycle <= CYCLES; cycle += 1) {
        stack.disconnect(target);
        await clock.sleep(DOWN_MS / 2);
        // The API's own liveness does not depend on its database.
        probes += 1;
        if (apiAlive(stack)) alive += 1;
        await clock.sleep(DOWN_MS / 2);
        stack.connect(target);
        await clock.sleep(UP_MS);
      }
      context.log(`${target}: ${CYCLES} drops of ${DOWN_MS / 1000} s`);
    }
    context.check(
      'the API stays alive while the network flaps',
      alive === probes,
      `${alive} of ${probes}`,
    );
    await expectRecovered(context, 'after the flapping');
    context.check(
      'the object store answers again',
      s3(stack, 'PUT', 'chaos/after-flapping.txt', 'x').status === 200,
    );
    const after = restartCounts(stack, SERVICES);
    const crashed = SERVICES.filter((service) => after[service] !== before[service]);
    context.check(
      'no service crashed or was restarted',
      crashed.length === 0,
      crashed.join(', ') || undefined,
    );
    context.gap(
      'a device uploading over a flapping network resumes the upload (F1.2 upload route and the E1 backlog drain)',
    );
  },
};
