// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { fakeClock } from './fake-clock.ts';
import { exitCode, type Outcome, runScenarios, type Scenario, summary } from './scenario.ts';
import { Stack } from './stack.ts';

const stack = new Stack(() => ({ status: 0, stdout: '', stderr: '' }));

function scenario(name: string, run: Scenario['run'], extra: Partial<Scenario> = {}): Scenario {
  return { name, title: `The ${name}`, covers: ['T0.6-14'], run, ...extra };
}

async function runAll(scenarios: Scenario[], heal: () => void = () => undefined) {
  const lines: string[] = [];
  const healed: number[] = [];
  const clock = fakeClock();
  const outcomes = await runScenarios(scenarios, {
    stack,
    clock,
    log: (line) => lines.push(line),
    heal: () => {
      healed.push(clock.now());
      heal();
    },
  });
  return { outcomes, lines, healed };
}

describe('a chaos run', () => {
  test('a scenario passes when all its checks do, and its gaps do not fail it', async () => {
    const { outcomes } = await runAll([
      scenario('good', async ({ check, gap, clock }) => {
        check('one', true, '2 s');
        gap('needs F2.1');
        await clock.sleep(3000);
      }),
    ]);
    expect(outcomes).toEqual([
      {
        name: 'good',
        title: 'The good',
        covers: ['T0.6-14'],
        status: 'passed',
        ms: 3000,
        checks: [{ name: 'one', ok: true, detail: '2 s' }],
        gaps: ['needs F2.1'],
      },
    ]);
  });

  test('a failed check fails the scenario but lets it run on; `require` stops it', async () => {
    const after: string[] = [];
    const { outcomes } = await runAll([
      scenario('soft', ({ check }) => {
        check('first', false);
        after.push('soft');
        return Promise.resolve();
      }),
      scenario('hard', ({ require }) => {
        require('first', false);
        after.push('hard');
        return Promise.resolve();
      }),
    ]);
    expect(outcomes.map(({ status }) => status)).toEqual(['failed', 'failed']);
    expect(after).toEqual(['soft']);
    expect(outcomes[1]?.error).toBeUndefined();
  });

  test('a scenario that throws fails with the error, and the stack is healed after each scenario', async () => {
    const { outcomes, healed } = await runAll([
      scenario('throws', () => Promise.reject(new Error('docker kill failed'))),
      scenario('next', ({ check }) => Promise.resolve(void check('ok', true))),
    ]);
    expect(outcomes[0]).toMatchObject({ status: 'failed', error: 'docker kill failed' });
    expect(outcomes[1]?.status).toBe('passed');
    expect(healed).toHaveLength(2);
  });

  test('a stack that cannot be healed ends the run', async () => {
    const { outcomes } = await runAll(
      [scenario('one', () => Promise.resolve()), scenario('two', () => Promise.resolve())],
      () => {
        throw new Error('postgres did not start');
      },
    );
    expect(outcomes.map(({ name }) => name)).toEqual(['one']);
    expect(outcomes[0]).toMatchObject({
      status: 'failed',
      checks: [
        {
          name: 'the stack is whole again afterwards',
          ok: false,
          detail: 'postgres did not start',
        },
      ],
    });
  });

  test('a pending scenario does not run and is listed with its reason', async () => {
    let ran = false;
    const { outcomes, healed } = await runAll([
      scenario(
        'webhook',
        () => {
          ran = true;
          return Promise.resolve();
        },
        { pending: 'no webhook route yet' },
      ),
    ]);
    expect(ran).toBe(false);
    expect(healed).toEqual([]);
    expect(outcomes[0]).toMatchObject({ status: 'pending', gaps: ['no webhook route yet'] });
  });
});

describe('the result of a run', () => {
  const outcome = (status: Outcome['status']): Outcome => ({
    name: status,
    title: status,
    covers: [],
    status,
    ms: 0,
    checks: [],
    gaps: [],
  });

  test('fails when a scenario failed or when nothing ran; pending ones do not fail it', () => {
    expect(exitCode([outcome('passed'), outcome('pending')])).toBe(0);
    expect(exitCode([outcome('passed'), outcome('failed')])).toBe(1);
    expect(exitCode([outcome('pending')])).toBe(1);
    expect(exitCode([])).toBe(1);
  });

  test('the summary has one row per scenario and every check, error and gap', () => {
    const text = summary([
      {
        ...outcome('failed'),
        name: 'archive-outage',
        title: 'B2 fails',
        covers: ['F0.6-AC11'],
        ms: 61_400,
        checks: [
          { name: 'writes', ok: true, detail: '20 writes' },
          { name: 'dropped', ok: false },
        ],
        gaps: ['alerts need T0.6-06'],
        error: 'boom',
      },
      { ...outcome('passed'), name: 'quiet' },
    ]);
    expect(text).toContain('| `archive-outage` | ❌ failed | 61 s | F0.6-AC11 |');
    expect(text).toContain('| `quiet` | ✅ passed | 0 s |  |');
    expect(text).toContain('## B2 fails (`archive-outage`)');
    expect(text).toContain(
      '- ✅ writes: 20 writes\n- ❌ dropped\n- ❌ stopped: boom\n- ⏸️ not checked yet: alerts need T0.6-06',
    );
    expect(text).not.toContain('## quiet');
  });
});
