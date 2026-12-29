// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { fakeClock } from './fake-clock.ts';
import { parseS3, s3 } from './objects.ts';
import {
  ApiProbe,
  apiAlive,
  FETCH_TIMEOUT_MS,
  fetchIn,
  objectStoreAnswers,
  powersyncReplicates,
  PROBE_TIMEOUT_MS,
} from './probes.ts';
import { FAST_FAILURE_MS } from './scenarios/objectstore-outage.ts';
import { WORKER_WAITING } from './scenarios/worker-crash.ts';
import { type CommandResult, type Docker, type RunOptions, Stack } from './stack.ts';

const ok = (stdout: string): CommandResult => ({ status: 0, stdout, stderr: '' });

/** Records the timeout of every call and answers with `stdout`. */
function recording(stdout: string) {
  const timeouts: (number | undefined)[] = [];
  const docker: Docker = (_, __, options?: RunOptions) => {
    timeouts.push(options?.timeoutMs);
    return ok(stdout);
  };
  return { timeouts, stack: new Stack(docker) };
}

describe('probes are bounded', () => {
  test('a request inside the stack gives up after its own timeout', () => {
    expect(fetchIn('http://api:8080/healthz')).toContain(
      `AbortSignal.timeout(${FETCH_TIMEOUT_MS})`,
    );
    expect(FETCH_TIMEOUT_MS).toBeLessThan(PROBE_TIMEOUT_MS);
  });

  test('every probe that runs a request kills its docker exec after PROBE_TIMEOUT_MS', async () => {
    const { timeouts, stack } = recording('200\n');
    apiAlive(stack);
    objectStoreAnswers(stack);
    await new ApiProbe(stack, fakeClock()).serves();
    s3(stack, 'GET', 'x');
    powersyncReplicates(stack);
    // powersyncReplicates also reads the slots with psql, which is not a request.
    expect(timeouts.slice(0, 5)).toEqual(Array(5).fill(PROBE_TIMEOUT_MS));
  });

  test('a probe that was killed is a failed probe', () => {
    const docker: Docker = () => ({ status: 124, stdout: '', stderr: '', timedOut: true });
    expect(apiAlive(new Stack(docker))).toBe(false);
  });
});

describe('S3 results (objectstore-outage)', () => {
  const printed = (value: object) => ok(`${JSON.stringify(value)}\n`);

  test('an HTTP answer, with how long it took', () => {
    expect(parseS3(printed({ status: 200, body: 'x', ms: 12 }))).toEqual({
      status: 200,
      body: 'x',
      ms: 12,
    });
  });

  test('a refused connection and a timeout are told apart', () => {
    expect(parseS3(printed({ status: 0, body: '', ms: 3, error: 'TypeError' }))).toMatchObject({
      failure: 'refused',
      ms: 3,
    });
    expect(
      parseS3(printed({ status: 0, body: '', ms: 5001, error: 'TimeoutError' })),
    ).toMatchObject({
      failure: 'timeout',
    });
  });

  test('a probe that did not run says nothing about the store', () => {
    expect(parseS3({ status: 1, stdout: '', stderr: 'service "api" is not running' }).failure).toBe(
      'exec',
    );
    expect(parseS3({ status: 124, stdout: '', stderr: '', timedOut: true }).failure).toBe('exec');
    expect(parseS3(ok('not json')).failure).toBe('exec');
  });

  test('a failure counts as fast only well inside the request timeout', () => {
    expect(FAST_FAILURE_MS).toBeLessThan(FETCH_TIMEOUT_MS);
  });
});

describe('worker-crash', () => {
  test("the waiting session must be the job's query, not the lock holder or any other", () => {
    expect(WORKER_WAITING).toMatch(/wait_event_type = 'Lock'/);
    expect(WORKER_WAITING).toMatch(/application_name <> 'chaos-lock'/);
    expect(WORKER_WAITING).toMatch(/query ILIKE '%tenants%'/);
  });
});
