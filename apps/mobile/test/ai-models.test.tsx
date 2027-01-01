// SPDX-License-Identifier: AGPL-3.0-only
// Settings → AI models (F0.9, T0.9-07) with a fake server: the task list with its chain badges, the capability-filtered
// picker with price, context, ZDR, batch and eval score, fallback order, params, the unevaluated-save confirmation and
// "Reset to default". No model is called: the answers are fixtures in the API's shape. The real API is in
// e2e/ai-models.spec.ts.
import { getLocales } from 'expo-localization';
import { fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { aiModel, aiTask, SCORE } from './ai-models-fixtures';
import { items, SIGNED_IN } from './secure-store';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const SESSION = {
  access_token: 'access',
  expires_in: 600,
  refresh_token: 'n'.repeat(43),
  device_id: SIGNED_IN.deviceId,
  user_id: SIGNED_IN.userId,
  tenant_id: SIGNED_IN.tenantId,
};

const EXTRACT = aiTask();
const VOICE = aiTask({
  task_key: 'tts.speak',
  requires: ['audio_out'],
  latency: 'L0',
  primary: {
    layer: 'tenant',
    model: { model_id: 'a/gone-voice', problem: 'model_gone', eval_score: null },
  },
  fallbacks: { layer: 'default', models: [] },
  problems: [{ kind: 'model_skipped', model: 'a/gone-voice' }],
  overridden: true,
});
const CONFIG = { tasks: [EXTRACT, VOICE] };

const HAIKU = aiModel({
  model_id: 'anthropic/claude-haiku-5.5',
  price: { prompt: '0.000001', completion: '0.000005' },
  context_length: 200_000,
  has_batch: true,
  eval_score: SCORE,
});
const LUNA = aiModel({
  model_id: 'openai/gpt-6-luna',
  price: { prompt: '0.0000004', completion: '0.0000016' },
  context_length: 400_000,
  has_zdr: false,
});
const FLASH = aiModel();
const MODELS = { models: [FLASH, HAIKU, LUNA] };

interface Call {
  route: string;
  query: string;
  body: string;
}

/** A server that answers each `METHOD path` with the next of its answers. */
function serve(answers: Record<string, Response[]>): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const request = input as Request;
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    calls.push({ route, query: url.search, body: await request.clone().text() });
    const answer = answers[route]?.shift();
    if (!answer) throw new TypeError('Network request failed');
    return answer;
  });
  return calls;
}

const json = (body: unknown, status = 200) => Response.json(body, { status });
const problem = (status: number, code: string, fields: string[] = []) =>
  json({ type: 'about:blank', title: 'x', status, code, fields }, status);
const bodies = (calls: Call[], route: string) =>
  calls.filter((call) => call.route === route).map(({ body }) => JSON.parse(body) as unknown);

function speak(tag: string) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: tag }] as unknown as ReturnType<typeof getLocales>);
}

beforeEach(() => {
  items.clear();
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  items.set('dawwen.device', SIGNED_IN.deviceId);
  speak('en-US');
});

const open = () => renderRouter('./app', { initialUrl: '/settings/ai-models' });

async function openTask(key: string) {
  await fireEvent.press(await screen.findByTestId(`ai-task-${key}`));
  return screen.findByTestId(`ai-task-editor-${key}`);
}

test('[T0.9-07] one row per task with its label, main model, chain badge and a red mark for a skipped model', async () => {
  serve({ 'POST /v1/auth/refresh': [json(SESSION)], 'GET /v1/ai/config': [json(CONFIG)] });
  await open();
  const extract = await screen.findByTestId('ai-task-extract.items');
  expect(extract).toHaveTextContent(/Extract items.*google\/gemini-3\.8-flash.*Default/);
  const voice = screen.getByTestId('ai-task-tts.speak');
  // A speech task names the way to the model.
  expect(voice).toHaveTextContent(/Voice.*openrouter:a\/gone-voice.*Yours.*No longer available/);
});

test('[T0.9-07] the editor shows the chain with its layers, the read-only prompt version and the budget fallback', async () => {
  serve({ 'POST /v1/auth/refresh': [json(SESSION)], 'GET /v1/ai/config': [json(CONFIG)] });
  await open();
  await openTask('extract.items');
  expect(screen.getByTestId('ai-task-facts')).toHaveTextContent(
    /extract\.items.*Prompt version 1.*Pipeline.*Needs: Structured output/,
  );
  expect(screen.getByTestId('ai-chain-primary')).toHaveTextContent(
    /google\/gemini-3\.8-flash.*Default.*Not evaluated/,
  );
  expect(screen.getAllByTestId('ai-chain-fallback')[0]).toHaveTextContent(
    /anthropic\/claude-haiku-5\.5.*Default/,
  );
  expect(screen.getByTestId('ai-budget-fallback')).toHaveTextContent(
    'When the budget runs out: anthropic/claude-haiku-5.5',
  );
  // Nothing to reset, nothing to save.
  expect(screen.queryByTestId('ai-task-reset')).toBeNull();
  expect(screen.getByTestId('ai-task-save')).toBeDisabled();
  expect(screen.queryByTestId('ai-tts-cost-rule')).toBeNull();
});

test('[F0.9-AC2] the picker asks for the task only, and shows price, context, ZDR, batch and eval score', async () => {
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'GET /v1/ai/models': [json(MODELS)],
  });
  await open();
  await openTask('extract.items');
  await fireEvent.press(screen.getByTestId('ai-change-primary'));
  const haiku = await screen.findByTestId('ai-model-option-anthropic/claude-haiku-5.5');
  // The server filters by the task's capabilities.
  expect(calls.find(({ route }) => route === 'GET /v1/ai/models')?.query).toBe(
    '?task=extract.items',
  );
  expect(haiku).toHaveTextContent(
    /\$1(\.00)? in · \$5(\.00)? out per 1M tokens, 200K context.*ZDR.*Batch.*Eval 85/,
  );
  const luna = screen.getByTestId('ai-model-option-openai/gpt-6-luna');
  expect(luna).toHaveTextContent(/\$0\.40 in · \$1\.60 out.*400K context.*Not evaluated/);
  expect(within(luna).queryByText('ZDR')).toBeNull();
  // The scored model comes first.
  const options = screen.getAllByTestId(/^ai-model-option-/);
  expect(options[0]).toHaveProp('testID', 'ai-model-option-anthropic/claude-haiku-5.5');

  await fireEvent.changeText(screen.getByLabelText('Search models'), 'luna');
  await waitFor(() => {
    expect(screen.getAllByTestId(/^ai-model-option-/)).toHaveLength(1);
  });
});

test('[F0.9-AC3] saving a model without an eval result asks first, and the confirmed save says so', async () => {
  const saved = aiTask({
    overridden: true,
    primary: {
      layer: 'tenant',
      model: { model_id: 'openai/gpt-6-luna', problem: null, eval_score: null },
    },
  });
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'GET /v1/ai/models': [json(MODELS)],
    'PUT /v1/ai/config': [json(saved)],
  });
  await open();
  await openTask('extract.items');
  await fireEvent.press(screen.getByTestId('ai-change-primary'));
  await fireEvent.press(await screen.findByTestId('ai-model-option-openai/gpt-6-luna'));
  expect(screen.getByTestId('ai-chain-primary')).toHaveTextContent(/openai\/gpt-6-luna.*Yours/);

  await fireEvent.press(screen.getByTestId('ai-task-save'));
  expect(await screen.findByText('Use a model that was not evaluated?')).toBeOnTheScreen();
  expect(screen.getByText(/openai\/gpt-6-luna\. The change is recorded/)).toBeOnTheScreen();
  // Cancel sends nothing.
  await fireEvent.press(screen.getByTestId('ai-unevaluated-cancel'));
  expect(calls.some(({ route }) => route === 'PUT /v1/ai/config')).toBe(false);

  await fireEvent.press(screen.getByTestId('ai-task-save'));
  await fireEvent.press(await screen.findByTestId('ai-unevaluated-confirm'));
  expect(await screen.findByText('Saved')).toBeOnTheScreen();
  expect(bodies(calls, 'PUT /v1/ai/config')).toEqual([
    {
      task_key: 'extract.items',
      primary: 'openai/gpt-6-luna',
      confirm_unevaluated: true,
    },
  ]);
  expect(await screen.findByTestId('ai-task-reset')).toBeOnTheScreen();
});

test('[F0.9-AC3] a scored model saves without the question; a 409 from the server still asks', async () => {
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'GET /v1/ai/models': [json(MODELS)],
    'PUT /v1/ai/config': [problem(409, 'E_MODEL_UNEVALUATED', ['primary']), json(EXTRACT)],
  });
  await open();
  await openTask('extract.items');
  await fireEvent.press(screen.getByTestId('ai-change-primary'));
  await fireEvent.press(await screen.findByTestId('ai-model-option-anthropic/claude-haiku-5.5'));
  await fireEvent.press(screen.getByTestId('ai-task-save'));
  // The app thought it scored; the server knows better, and its fields name the model.
  expect(await screen.findByText('Use a model that was not evaluated?')).toBeOnTheScreen();
  expect(
    screen.getByText(
      'These models have no eval result for this task, so nobody knows how well they do it: ' +
        'anthropic/claude-haiku-5.5. The change is recorded.',
    ),
  ).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('ai-unevaluated-confirm'));
  await waitFor(() => {
    expect(bodies(calls, 'PUT /v1/ai/config')).toEqual([
      {
        task_key: 'extract.items',
        primary: 'anthropic/claude-haiku-5.5',
        fallbacks: [],
        confirm_unevaluated: false,
      },
      {
        task_key: 'extract.items',
        primary: 'anthropic/claude-haiku-5.5',
        fallbacks: [],
        confirm_unevaluated: true,
      },
    ]);
  });
});

test('[F0.9-AC3] a 409 for the tenant-owned budget fallback names it, though the app knew nothing against it', async () => {
  const owned = aiTask({
    overridden: true,
    budget_fallback: {
      layer: 'tenant',
      model: { model_id: 'a/budget', problem: null, eval_score: SCORE },
      without_model: null,
    },
  });
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json({ tasks: [owned] })],
    'PUT /v1/ai/config': [problem(409, 'E_MODEL_UNEVALUATED', ['budget_fallback']), json(owned)],
  });
  await open();
  await openTask('extract.items');
  await fireEvent.press(screen.getByRole('radio', { name: 'High' }));
  await fireEvent.press(screen.getByTestId('ai-task-save'));
  expect(await screen.findByText(/how well they do it: a\/budget\. The change/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('ai-unevaluated-confirm'));
  expect(await screen.findByText('Saved')).toBeOnTheScreen();
  expect(bodies(calls, 'PUT /v1/ai/config')).toEqual([
    {
      task_key: 'extract.items',
      params: { reasoning: 'high' },
      budget_fallback: 'a/budget',
      confirm_unevaluated: false,
    },
    {
      task_key: 'extract.items',
      params: { reasoning: 'high' },
      budget_fallback: 'a/budget',
      confirm_unevaluated: true,
    },
  ]);
});

test('[T0.9-07] a refused save or reset says why and keeps the draft', async () => {
  const owned = aiTask({
    overridden: true,
    params: { layer: 'tenant', value: { reasoning: 'low' } },
  });
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json({ tasks: [owned] })],
    'PUT /v1/ai/config': [
      problem(422, 'E_MODEL_CAPABILITY', ['primary']),
      problem(403, 'E_FORBIDDEN'),
    ],
  });
  await open();
  await openTask('extract.items');
  await fireEvent.press(screen.getByRole('radio', { name: 'Off' }));
  await fireEvent.press(screen.getByTestId('ai-task-save'));
  expect(await screen.findByTestId('ai-task-error')).toHaveTextContent(
    'This model cannot do this task. Please choose one of the models offered for it.',
  );
  expect(screen.queryByText('Use a model that was not evaluated?')).toBeNull();
  // The change is still there to try again.
  expect(screen.getByTestId('ai-task-save')).toBeEnabled();

  await fireEvent.press(screen.getByTestId('ai-task-reset'));
  await waitFor(() => {
    expect(screen.getByTestId('ai-task-error')).toHaveTextContent(
      'This account is not allowed to do this.',
    );
  });
  expect(screen.getByTestId('ai-task-reset')).toBeOnTheScreen();
});

test('[T0.9-07] a picker whose models cannot load says so, and offers none', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'GET /v1/ai/models': [problem(500, 'E_INTERNAL')],
  });
  await open();
  await openTask('extract.items');
  await fireEvent.press(screen.getByTestId('ai-change-primary'));
  expect(await screen.findByTestId('ai-model-picker-error')).toBeOnTheScreen();
  expect(screen.queryAllByTestId(/^ai-model-option-/)).toHaveLength(0);
  expect(screen.queryByText('No model matches.')).toBeNull();
});

test('[T0.9-07] fallbacks are added from the picker, reordered and removed, at most three', async () => {
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'GET /v1/ai/models': [
      json({
        models: [
          ...MODELS.models,
          aiModel({ model_id: 'a/two', eval_score: SCORE }),
          aiModel({ model_id: 'a/three', eval_score: SCORE }),
        ],
      }),
    ],
    'PUT /v1/ai/config': [json(EXTRACT)],
  });
  await open();
  await openTask('extract.items');
  await fireEvent.press(screen.getByTestId('ai-add-fallback'));
  // What is already in the chain is not offered again.
  await screen.findByTestId('ai-model-option-a/two');
  expect(screen.queryByTestId('ai-model-option-anthropic/claude-haiku-5.5')).toBeNull();
  expect(screen.queryByTestId('ai-model-option-google/gemini-3.8-flash')).toBeNull();
  await fireEvent.press(screen.getByTestId('ai-model-option-a/two'));
  await fireEvent.press(screen.getByTestId('ai-add-fallback'));
  await fireEvent.press(await screen.findByTestId('ai-model-option-a/three'));
  expect(screen.getByTestId('ai-add-fallback')).toBeDisabled();
  expect(screen.getByText('A chain has at most three fallbacks.')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('ai-fallback-up-2'));
  await fireEvent.press(screen.getByTestId('ai-fallback-remove-0'));
  const rows = screen.getAllByTestId('ai-chain-fallback');
  expect(rows).toHaveLength(2);
  expect(rows[0]).toHaveTextContent(/a\/three/);
  expect(rows[1]).toHaveTextContent(/a\/two/);

  await fireEvent.press(screen.getByTestId('ai-task-save'));
  await waitFor(() => {
    expect(bodies(calls, 'PUT /v1/ai/config')).toEqual([
      { task_key: 'extract.items', fallbacks: ['a/three', 'a/two'], confirm_unevaluated: false },
    ]);
  });
});

test('[T0.9-07] params: reasoning, temperature and max tokens within the task budget', async () => {
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'PUT /v1/ai/config': [json(EXTRACT)],
  });
  await open();
  await openTask('extract.items');
  await fireEvent.changeText(screen.getByLabelText('Max output tokens'), '9000');
  expect(screen.getByText('A whole number from 1 to 4,000.')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Temperature'), '3');
  expect(screen.getByText('A number from 0 to 2.')).toBeOnTheScreen();
  expect(screen.getByTestId('ai-task-save')).toBeDisabled();

  await fireEvent.changeText(screen.getByLabelText('Max output tokens'), '1200');
  await fireEvent.changeText(screen.getByLabelText('Temperature'), '0.4');
  await fireEvent.press(screen.getByRole('radio', { name: 'Medium' }));
  await fireEvent.press(screen.getByTestId('ai-task-save'));
  await waitFor(() => {
    expect(bodies(calls, 'PUT /v1/ai/config')).toEqual([
      {
        task_key: 'extract.items',
        params: { reasoning: 'medium', temperature: 0.4, max_tokens: 1200 },
        confirm_unevaluated: false,
      },
    ]);
  });
});

test('[T0.9-07] Reset to default sends only the task, and the voice task repeats the cost rule (D-105)', async () => {
  const reset = aiTask({
    task_key: 'tts.speak',
    requires: ['audio_out'],
    latency: 'L0',
    primary: {
      layer: 'default',
      model: {
        model_id: 'google/gemini-3.8-flash-lite-tts',
        problem: null,
        eval_score: null,
      },
    },
    fallbacks: { layer: 'default', models: [] },
  });
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'GET /v1/ai/models': [json({ models: [] })],
    'PUT /v1/ai/config': [json(reset)],
  });
  await open();
  await openTask('tts.speak');
  expect(screen.getByTestId('ai-tts-cost-rule')).toHaveTextContent(
    /never silently above the \$50 cap/,
  );
  expect(screen.getByTestId('ai-chain-primary')).toHaveTextContent(/No longer available/);
  await fireEvent.press(screen.getByTestId('ai-change-primary'));
  expect(await screen.findByTestId('ai-model-picker-cost-rule')).toBeOnTheScreen();
  expect(await screen.findByText('No model matches.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText('Cancel'));

  await fireEvent.press(screen.getByTestId('ai-task-reset'));
  expect(await screen.findByText('Back to the default')).toBeOnTheScreen();
  expect(bodies(calls, 'PUT /v1/ai/config')).toEqual([
    { task_key: 'tts.speak', confirm_unevaluated: false },
  ]);
  expect(screen.getByTestId('ai-chain-primary')).toHaveTextContent(
    /openrouter:google\/gemini-3\.8-flash-lite-tts.*Default/,
  );
  expect(screen.queryByTestId('ai-task-reset')).toBeNull();

  await fireEvent.press(screen.getByText('All tasks'));
  expect(await screen.findByTestId('ai-task-tts.speak')).toHaveTextContent(/Default/);
});

test('offline: the section says it needs the internet, and Try again recovers in place', async () => {
  const answers: Record<string, Response[]> = { 'POST /v1/auth/refresh': [json(SESSION)] };
  serve(answers);
  await open();
  expect(await screen.findByTestId('ai-models-error')).toHaveTextContent(
    'These settings need an internet connection.',
  );
  answers['GET /v1/ai/config'] = [json(CONFIG)];
  await fireEvent.press(screen.getByTestId('ai-models-retry'));
  expect(await screen.findByTestId('ai-task-extract.items')).toBeOnTheScreen();
  expect(screen.queryByTestId('ai-models-error')).toBeNull();
});

test('while the tasks load, the section says so', async () => {
  serve({ 'POST /v1/auth/refresh': [json(SESSION)] });
  const answer = Promise.withResolvers<Response>();
  const server = jest.mocked(globalThis.fetch);
  const others = server.getMockImplementation();
  server.mockImplementation((input) =>
    new URL((input as Request).url).pathname === '/v1/ai/config'
      ? answer.promise
      : (others?.(input) ?? Promise.reject(new TypeError('Network request failed'))),
  );
  await open();
  expect(await screen.findByText('Loading tasks…')).toBeOnTheScreen();
  expect(screen.queryByTestId('ai-tasks')).toBeNull();
  answer.resolve(json(CONFIG));
  expect(await screen.findByTestId('ai-tasks')).toBeOnTheScreen();
  expect(screen.queryByTestId('ai-models-loading')).toBeNull();
});

test('[T0.9-07] a member is refused, in Arabic too', async () => {
  speak('ar-EG');
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [problem(403, 'E_FORBIDDEN')],
  });
  await open();
  expect(await screen.findByTestId('ai-models-error')).toHaveTextContent(
    'هذا الإجراء غير مسموح لهذا الحساب.',
  );
  expect(screen.queryByTestId('ai-tasks')).toBeNull();
  expect(screen.getByText('إعادة المحاولة')).toBeOnTheScreen();
});

test('[T0.9-07] the section holds the model tasks first, then the speech providers (T0.9-09)', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'GET /v1/ai/speech-providers': [json({ can_store_keys: true, providers: [] })],
  });
  await open();
  const tasks = await screen.findByTestId('ai-models');
  const speech = await screen.findByTestId('speech-providers');
  const parts = screen.getAllByTestId(/^(ai-models|speech-providers)$/);
  expect(parts).toEqual([tasks, speech]);
  // One string for the voice cost rule (D-105), here and in the voice task's picker.
  expect(within(speech).getByTestId('speech-cost-rule')).toHaveTextContent(
    /never silently above the \$50 cap/,
  );
});

const SAMPLES = {
  samples: [
    { id: 'cleanup-fillers', text: 'آآ يعني لازم اكلم المورد بكره', source: 'voice' },
    { id: 'cleanup-glossary', text: 'محتاج ابعت الانفويس', source: 'typed' },
  ],
};
const run = (model: string, more: object = {}) => ({
  model,
  served_model: model,
  status: 'done',
  text: 'لازم أكلم المورد بكرة.',
  output: { clean: 'لازم أكلم المورد بكرة.' },
  error_code: null,
  cost_usd: 0.0003,
  cost_source: 'provider_reported',
  list_cost_usd: 0.0003,
  requests: 1,
  latency_ms: 840,
  input_tokens: 1000,
  output_tokens: 100,
  ...more,
});
const TRY = {
  task_key: 'extract.items',
  sample_id: 'cleanup-glossary',
  current: run('google/gemini-3.8-flash'),
  tried: run('openai/gpt-6-luna', {
    cost_usd: 0.0009,
    cost_source: 'estimated',
    list_cost_usd: 0.0009,
    latency_ms: 1210,
  }),
};

test('[T0.9-08] "Try this model" runs a stored sample with the current and the chosen model, side by side', async () => {
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'GET /v1/ai/samples': [json(SAMPLES)],
    'GET /v1/ai/models': [json(MODELS)],
    'POST /v1/ai/try': [json(TRY)],
  });
  await open();
  await openTask('extract.items');
  // Nothing is asked until the owner opens the part.
  expect(calls.some(({ route }) => route === 'GET /v1/ai/samples')).toBe(false);
  await fireEvent.press(screen.getByTestId('ai-try-open'));
  const sample = await screen.findByTestId('ai-try-sample-cleanup-glossary');
  expect(calls.find(({ route }) => route === 'GET /v1/ai/samples')?.query).toBe(
    '?task=extract.items',
  );
  // The first sample is chosen; nothing runs without a model to try.
  expect(screen.getByRole('radio', { name: 'آآ يعني لازم اكلم المورد بكره' })).toBeChecked();
  expect(screen.getByTestId('ai-try-model')).toHaveTextContent('No model chosen to try yet.');
  expect(screen.getByTestId('ai-try-run')).toBeDisabled();

  await fireEvent.press(sample);
  await fireEvent.press(screen.getByTestId('ai-try-choose'));
  // The picker opens with its own title: the button and the sheet's heading.
  await screen.findByTestId('ai-model-option-openai/gpt-6-luna');
  expect(screen.getAllByText('Choose a model to try')).toHaveLength(2);
  await fireEvent.press(await screen.findByTestId('ai-model-option-openai/gpt-6-luna'));
  expect(screen.getByTestId('ai-try-model')).toHaveTextContent('Model to try: openai/gpt-6-luna');
  // Trying changes nothing of the chain, so there is nothing to save.
  expect(screen.getByTestId('ai-chain-primary')).toHaveTextContent(
    /^google\/gemini-3\.8-flash.*Default/,
  );
  expect(screen.getByTestId('ai-task-save')).toBeDisabled();

  await fireEvent.press(screen.getByTestId('ai-try-run'));
  const current = await screen.findByTestId('ai-try-current');
  expect(bodies(calls, 'POST /v1/ai/try')).toEqual([
    { task_key: 'extract.items', model: 'openai/gpt-6-luna', sample_id: 'cleanup-glossary' },
  ]);
  expect(current).toHaveTextContent(
    /Current model.*google\/gemini-3\.8-flash.*لازم أكلم المورد بكرة\..*\$0\.30 per 1,000 runs.*840 ms.*1,000 tokens in, 100 out/,
  );
  expect(screen.getByTestId('ai-try-tried')).toHaveTextContent(
    /Model on trial.*openai\/gpt-6-luna.*\$0\.90 per 1,000 runs, estimated.*1,210 ms/,
  );
  expect(screen.getByTestId('ai-try-compared')).toHaveTextContent(
    'Costs more than the current model',
  );
});

test('[T0.9-08] a main model picked but not saved is the one to try; a failed side says why', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'GET /v1/ai/models': [json(MODELS)],
    'GET /v1/ai/samples': [json(SAMPLES)],
    'POST /v1/ai/try': [
      json({
        ...TRY,
        tried: run('openai/gpt-6-luna', {
          status: 'failed',
          text: null,
          output: null,
          error_code: 'E_AI_BAD_ANSWER',
          // The first answer and its repair, both paid for.
          cost_usd: 0.0002,
          list_cost_usd: 0.0002,
          requests: 2,
          input_tokens: 2000,
          output_tokens: 10,
        }),
      }),
    ],
  });
  await open();
  await openTask('extract.items');
  await fireEvent.press(screen.getByTestId('ai-change-primary'));
  await fireEvent.press(await screen.findByTestId('ai-model-option-openai/gpt-6-luna'));
  await fireEvent.press(screen.getByTestId('ai-try-open'));
  await screen.findByTestId('ai-try-sample-cleanup-fillers');
  expect(screen.getByTestId('ai-try-model')).toHaveTextContent('Model to try: openai/gpt-6-luna');
  await fireEvent.press(screen.getByTestId('ai-try-run'));
  const tried = await screen.findByTestId('ai-try-tried');
  expect(tried).toHaveTextContent(
    /No usable answer \(E_AI_BAD_ANSWER\).*\$0\.20 per 1,000 runs.*Requests: 2/,
  );
  // No comparison without two costs.
  expect(screen.queryByTestId('ai-try-compared')).toBeNull();
});

test('[T0.9-08] a task without a stored sample says so; a try refused at the cap says why, in Arabic too', async () => {
  speak('ar-EG');
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'GET /v1/ai/models': [json(MODELS)],
    'GET /v1/ai/samples': [json({ samples: [] }), json(SAMPLES)],
    'POST /v1/ai/try': [problem(409, 'E_BUDGET_CAPPED')],
  });
  await open();
  await openTask('extract.items');
  await fireEvent.press(screen.getByTestId('ai-try-open'));
  expect(await screen.findByTestId('ai-try-no-samples')).toHaveTextContent(
    'المهمة دي لسه مالهاش ملاحظة محفوظة للتجربة، فمينفعش تتجرب هنا.',
  );
  expect(screen.queryByTestId('ai-try-run')).toBeNull();

  await fireEvent.press(screen.getByText('كل المهام'));
  await openTask('extract.items');
  await fireEvent.press(screen.getByTestId('ai-try-open'));
  await screen.findByTestId('ai-try-sample-cleanup-fillers');
  await fireEvent.press(screen.getByTestId('ai-try-choose'));
  await fireEvent.press(await screen.findByTestId('ai-model-option-openai/gpt-6-luna'));
  await fireEvent.press(screen.getByTestId('ai-try-run'));
  expect(await screen.findByTestId('ai-try-error')).toHaveTextContent(
    'ميزانية الذكاء الاصطناعي لهذا الشهر انتهت، لذلك تجربة الموديلات متوقفة حتى رفع الحد أو بداية الشهر الجديد.',
  );
  expect(screen.queryByTestId('ai-try-results')).toBeNull();
});

test('[T0.9-08] the comparison uses the list cost: a side that was cheap only by a cached prompt is not cheaper', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/config': [json(CONFIG)],
    'GET /v1/ai/models': [json(MODELS)],
    'GET /v1/ai/samples': [json(SAMPLES)],
    'POST /v1/ai/try': [
      json({
        ...TRY,
        // The current model paid a tenth thanks to its cache; at list price the two cost the same.
        current: run('google/gemini-3.8-flash', { cost_usd: 0.00003, list_cost_usd: 0.0003 }),
        tried: run('openai/gpt-6-luna', { cost_usd: 0.0003, list_cost_usd: 0.0003 }),
      }),
    ],
  });
  await open();
  await openTask('extract.items');
  await fireEvent.press(screen.getByTestId('ai-change-primary'));
  await fireEvent.press(await screen.findByTestId('ai-model-option-openai/gpt-6-luna'));
  await fireEvent.press(screen.getByTestId('ai-try-open'));
  await screen.findByTestId('ai-try-sample-cleanup-fillers');
  await fireEvent.press(screen.getByTestId('ai-try-run'));
  // What was paid stays as paid.
  expect(await screen.findByTestId('ai-try-current-facts')).toHaveTextContent(
    /\$0\.03 per 1,000 runs/,
  );
  expect(screen.getByTestId('ai-try-compared')).toHaveTextContent(
    'About the same cost as the current model',
  );
});
