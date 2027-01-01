// SPDX-License-Identifier: AGPL-3.0-only
import { createAiClient, readSnapshot, resolveTask, TASK_KEYS } from '@dawwen/ai';
import { describe, expect, test } from 'vitest';
import { TRY_TASKS, tryRequest, trySamples } from './samples.js';

const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));

/** The real client, with a "provider" that gives the recorded answer: no network. */
function replay(content: string) {
  return createAiClient({
    apiKey: 'test-key',
    catalog: () => catalog,
    log: { record: () => Promise.resolve(), complete: () => Promise.resolve() },
    onError: (error) => {
      throw error;
    },
    fetch: (_url, init = {}) => {
      const { models } = JSON.parse(init.body as string) as { models: string[] };
      return Promise.resolve(
        Response.json({
          id: 'gen-1',
          model: models[0],
          provider: 'Recorded',
          choices: [{ finish_reason: 'stop', message: { content } }],
          usage: { prompt_tokens: 900, completion_tokens: 80 },
        }),
      );
    },
  });
}

const all = TRY_TASKS.flatMap((task) => trySamples(task));

describe('the stored synthetic samples of "Try this model"', () => {
  test('exist for the tasks with a prompt, with unique ids', () => {
    expect(TRY_TASKS).toEqual(['text.cleanup', 'route.workspace']);
    for (const task of TRY_TASKS) expect(trySamples(task).length).toBeGreaterThanOrEqual(2);
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
  });

  test('a task without a prompt has none', () => {
    const others = TASK_KEYS.filter((key) => !TRY_TASKS.includes(key));
    for (const key of others) expect(trySamples(key)).toEqual([]);
    expect(tryRequest('extract.items', 'cleanup-fillers')).toBeUndefined();
  });

  test('a sample is found only under its own task', () => {
    expect(tryRequest('route.workspace', 'cleanup-fillers')).toBeUndefined();
    expect(tryRequest('text.cleanup', 'nope')).toBeUndefined();
  });

  test.each(all)(
    "$id renders the task prompt with the note in its block, as the owner's own",
    ({ id, task, text }) => {
      const request = tryRequest(task, id);
      expect(request?.thirdParty).toBe(false);
      expect(request?.messages[0]).toMatchObject({ role: 'system' });
      expect(JSON.stringify(request?.messages.at(-1))).toContain(text);
    },
  );

  test.each(all)(
    '$id: the recorded answer passes the schema through the real client',
    async ({ id, task }) => {
      const request = tryRequest(task, id);
      if (!request) throw new Error(id);
      const resolved = resolveTask(task, {}, { catalog, now: new Date('2026-12-31') });
      const answer = await replay(request.recorded).chat({
        task: resolved.task,
        tenantId: '00000000-0000-4000-8000-000000000001',
        messages: request.messages,
        thirdParty: request.thirdParty,
        output: request.output,
      });
      expect(answer.output).toEqual(JSON.parse(request.recorded));
      expect(request.summarize(answer.output)).not.toBe('');
    },
  );

  test('summaries read as the owner would: the clean text, or the workspace, project and reason', () => {
    const cleanup = tryRequest('text.cleanup', 'cleanup-self-correction');
    expect(cleanup?.summarize(JSON.parse(cleanup.recorded))).toBe(
      'فكرني أروح النادي الساعة ستة بعد الشغل.',
    );
    const route = tryRequest('route.workspace', 'route-restaurant');
    expect(route?.summarize(JSON.parse(route.recorded))).toBe(
      'مطعم الشيخ زايد · منيو رمضان · فيها «الشيف» و«منيو الشهر» وده مشروع منيو رمضان في المطعم',
    );
    const clinic = tryRequest('route.workspace', 'route-clinic');
    expect(clinic?.summarize(JSON.parse(clinic.recorded))).toBe(
      'عيادة الأسنان · الحجوزات والتعقيم كلام العيادة',
    );
  });

  test('a summary refuses an answer that does not fit the schema', () => {
    expect(() => tryRequest('text.cleanup', 'cleanup-fillers')?.summarize({ clean: '' })).toThrow();
  });

  test('every replaced phrase of a recorded cleanup is in the note', () => {
    for (const { id, text } of trySamples('text.cleanup')) {
      const recorded = JSON.parse(tryRequest('text.cleanup', id)?.recorded ?? '{}') as {
        replacements: { raw: string }[];
      };
      for (const { raw } of recorded.replacements) expect(text).toContain(raw);
    }
  });
});
