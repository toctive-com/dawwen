# Spoken replies (TTS)

The agent reads its replies aloud in an Egyptian voice ([E3 F3.3](plan/features/E3-agent.md#f33-spoken-replies-tts-egyptian-voice),
[03-ai §4](plan/03-ai.md)). This page is the map: which code turns a reply into audio, how to add a voice provider and
how to test it without a real call. The details of the OpenRouter adapter (what each model takes, retries, the
`ai_usage` row) are in [AI models → Text to speech](ai-models.md#text-to-speech). What the owner sees is in
[Spoken replies](help/en/spoken-replies.md).

## From a reply to audio

```text
reply (Markdown + chips)
  → shapeSpokenReply()        @dawwen/core   what is read, and how much        (T3.3-04, done)
  → spokenForm()              @dawwen/core   how numbers, times, money sound   (T3.3-02, done)
  → sentence segmenter        planned        (T3.3-03)
  → TtsProvider.stream()      @dawwen/ai     audio                             (T3.3-01, done)
  → cache, GET /v1/tts/:id    planned        (T3.3-03)
  → player                    planned        (T3.3-05)
```

The two text steps are pure functions of `packages/core/src/speech`, so a phone and the server shape the same reply the
same way. They run in this order because shaping counts words and cuts at sentences while the digits are still digits;
`spokenForm` then spells them out.

```ts
import { shapeSpokenReply, spokenForm } from '@dawwen/core';

const shaped = shapeSpokenReply({ text: reply.markdown, chips }, { language: 'ar' });
if (shaped.text !== '') {
  const text = spokenForm(shaped.text, { language: shaped.language, addressGender, day, franco, aliases });
  const stream = await tts.stream!({ text, voice, speed, format: 'pcm16', signal, call });
}
```

### Shaping (`shaping.ts`)

`shapeSpokenReply({ text, chips }, options)` returns `{ text, language, estimatedSeconds, omittedListItems,
detailsOnScreen }`. The text on screen is never changed; this is only what the voice gets.

- Markdown goes: emphasis, links by their text, headings as sentences, inline code by its text. Code blocks, images
  and HTML are not read; a reply that had code ends with the "details on the screen" phrase.
- Lists and tables are read by their first `listLimit` items (default `SPOKEN_LIST_LIMIT`, 3), then «وفيه كمان تلات
  حاجات على الشاشة» / "And 3 more on the screen."
- Chips are read by their titles before the answer, as the chat shows them; a title the text already says is skipped.
- The reading is capped at `maxSeconds` (default `SPOKEN_MAX_SECONDS`, 25 s), counted with `SPEAKING_RATE` (Arabic 60
  words per 25 s, English 155 words a minute; a number counts as the words it is read as). Over the cap, the text is cut
  at the end of a sentence, else a clause, else a word, and ends with «التفاصيل على الشاشة.» / "The details are on the
  screen." `maxSeconds: Infinity` turns the cap off.
- Without `language`, a reply whose words are mostly Arabic (Franco counts as Arabic) is `ar`, else `en`.

### Spoken form (`spoken-form.ts`)

`spokenForm(text, options)` rewrites Arabic text the way an Egyptian says it: digits of both systems, links, phone
numbers and IDs by digit groups, money («EGP 1,500» → «ألف وخمسمية جنيه»), percentages, dates, times with the part of
the day («15:45» → «أربعة إلا ربع العصر»), counted nouns with agreement, and the vowel of «عندك» / «إنت» from
`addressGender`. English text (`language: 'en'`) only loses its emoji: an English voice reads numbers itself.

- Pass `language` when you speak one sentence at a time: «EGP 1,500.» alone has no Arabic letter to detect.
- `day` gives the prayer times that name the part of the day; without it, fixed Cairo hours are used.
- `franco` and `aliases` come from `detectFranco` of `@dawwen/i18n` on the same text; Franco words are spoken in
  Arabic letters, English words stay Latin.

The table tests are `spoken-form.fixtures.ts`; add a row there for every new case.

## The adapter interface

`TtsProvider` (`packages/ai/src/speech/tts.ts`) is what every voice provider implements:

| Member | What it is |
| --- | --- |
| `id` | The adapter, such as `openrouter-tts`. It becomes `TtsAudio.provider` and the provider of the usage row. |
| `capabilities` | `streaming`, `formats` (`mp3`, `pcm16`), `maxCharsPerRequest`, `pcmSampleRate`. |
| `zdr` | The adapter may be given text that quotes other people (D-027) because it can send it to endpoints that keep nothing, and does. |
| `voices({ task, models })` | The voices of its run of the chain, as `TtsVoice` (`id`, BCP 47 `locale` or `mul`, `gender`, `styles`). |
| `synthesize(request)` | The whole audio of one text, as `TtsAudio`: bytes, format, sample rate, provider, model, `characters`, `costUsd`. |
| `stream(request)` | Optional. The audio as it is made, as `TtsStream` (an async iterable of byte pieces with the format, sample rate and model). |

A `TtsRequest` has the `text` (already shaped and in spoken form: the adapter reads it as it is), the `voice`, an
optional `style` (`warm`, `neutral`, `energetic`) and `speed` (`TTS_SPEED`, 0.8 to 1.5), the `format`, a `signal`, and a
`call`: the resolved `tts.speak` task, the `models` of the chain this adapter serves, the tenant and user, the
`subject` for `ai_usage`, `thirdParty` and the `deadline` of the first audio.

The contract every adapter keeps:

- Refuse before any request what cannot be read: an empty text, a speed outside 0.8 to 1.5, a text over
  `maxCharsPerRequest` (`E_AI_BAD_REQUEST`, `E_AI_TOO_LONG`). Splitting a long text is the caller's job.
- With `thirdParty` (or `strictPrivacy`), send only to endpoints that keep nothing. If the run has none, send nothing and
  fail with `E_AI_NO_PROVIDER`.
- Serve only its own run: `call.models` when the chain mixes adapters, else the whole chain, which must then be all its
  own models. A chain of another adapter's models is a programming error and throws.
- `stream()` fails like `synthesize()` until the first audio. After it, a failure ends the iteration with an `AiError`
  and no other model is asked, because the audio may already be playing. Leaving the loop or aborting `signal` stops the
  request.
- Exactly one `ai_usage` row per request, with `chars` (the characters read), written when it ends, fails or is stopped.

## Add a provider

**A model on OpenRouter.** Add it to the `tts.speak` chain (defaults, the server environment or Settings) and, when it
takes more than a plain request, a row to `OPENROUTER_TTS_MODELS` in `openrouter-tts.ts`: its formats, its own voices
and default voice, the speed range it takes, whether it takes `instructions`, its `provider.options` and its `pcm` rate.
A field a model does not take is a 400, so only what is in its row is sent. It must be in the catalog with
`path: audio.speech` (`pnpm ai:catalog`).

**A provider called directly** (T3.3-07 brings the bake-off winner this way):

1. Write `packages/ai/src/speech/<provider>-tts.ts` exporting `create<Provider>Tts(options): TtsProvider`. Take
   `fetch`, `now` and `random` as options so tests can fake them, and the tenant's key through `createSpeechKeys`
   (kind `speech_key:<provider>` in `tenant_secrets`, [direct providers](ai-models.md#direct-providers-t21-93)). Never
   put a word of the key in an error, a log or a usage row.
2. Name its models `<provider>:<model>` in the chain; `directProvider()` tells them from OpenRouter ids, and
   `openrouter-tts` leaves them to you. The helpers of `direct.ts` (`directRun`, `walkRun`: one quick retry, then the
   next model; `E_AI_AUTH` and `E_AI_NO_CREDIT` stop it; `httpFailure`, `keyOf`) are typed for speech to text today
   (`SttCall`, `audio_seconds`): widen them to `TtsCall` and `chars` rather than copying them.
3. Set `zdr` only when the provider's terms say it keeps nothing; until then third-party text must not reach it.
4. Record each request with the cost it estimates (`cost_source: estimated`) when the provider reports none.
5. Export it from `packages/ai/src/index.ts`, add a row to the table of [AI models](ai-models.md#text-to-speech), and
   list its voices in `REPLY_VOICES` (`packages/core/src/settings/reply-voice.ts`) only once they have been listened to.

## Configuration

| Where | What |
| --- | --- |
| `TASKS['tts.speak']` in `packages/ai/src/registry/defaults.ts` | The seed chain (`google/gemini-3.8-flash-lite-tts`, then `elevenlabs/eleven-v4-turbo`), latency `L0`, and `pause` when the budget is spent. |
| `DAWWEN_AI__TTS_SPEAK__MODEL`, `DAWWEN_AI__TTS_SPEAK__FALLBACKS` | The server layer of the chain ([how a model is chosen](ai-models.md#how-a-model-is-chosen)). |
| `OPENROUTER_API_KEY` | The key the AI client sends to OpenRouter (a secret; see [secrets](secrets.md)). |
| `AI_FAKE` | Runs the API and the worker with the fixture providers of `@dawwen/testing`, with no provider at all. |
| Settings → AI models | The tenant layer of the chain, and the keys of direct speech providers. |
| `user_settings.ai_prefs` | `agent_reply_voice` (`auto`, `always`, `never`), `tts_voice` (null: the default voice) and `tts_speed` (0.5 to 2 accepted; the screen offers `REPLY_SPEEDS`, 0.8 to 1.5). Written with `settings.update` from Settings → Assistant (T3.3-06). |

`OpenRouterTtsOptions.voices` sets the voice each model reads with when the chosen voice belongs to another model, for
example the ElevenLabs voice id of the fallback when the owner's voice is a Gemini one.

## Caching and fallbacks

- **Fallback across models.** Until the first audio, the client walks the run: a transient failure is tried once more on
  the same model, then the next one. A model that cannot give the asked format, or has no voice for the request, is left
  out (Gemini has no `mp3`, so an `mp3` request starts at ElevenLabs).
- **Fallback to text.** A spoken reply never holds back the text: when every model fails, the reply stays text only
  (F3.3 Behavior 7). With the budget spent, `tts.speak` pauses and replies are text only.
- **Other people's words.** The adapter already refuses to send third-party text to a non-ZDR endpoint. The rule that
  replaces such a sentence with «التفاصيل على الشاشة» and the round-trip check are T3.3-12 (planned).
- **Cache.** Planned with the pipeline (T3.3-03): mp3 audio by `(text_hash, voice)` in `t/{tenant_id}/tts/{id}.mp3`. An
  event stream that ends without `speech.audio.done` is cut short and must never be cached; the client already ends it
  with an `AiError`.

## Tests

No test makes a real call. Pick the level that fits:

- **Text steps.** `shapeSpokenReply` and `spokenForm` are pure: call them in a unit test
  (`shaping.test.ts`, `spoken-form.test.ts` and the table in `spoken-form.fixtures.ts`).
- **An adapter.** Build the real client with a fake `fetch` that answers with an event stream, as
  `openrouter-tts.test.ts` does, and read back the request bodies and usage rows:

  ```ts
  const frame = (event: object) => `data: ${JSON.stringify(event)}\n\n`;
  const sse = (events: object[]) => () =>
    new Response(events.map(frame).join(''), { headers: { 'content-type': 'text/event-stream' } });

  const client = createAiClient({ apiKey: 'test-key', catalog: () => catalog, log, onError: vi.fn(),
    costDelaysMs: [0], random: () => 0, fetch: () => Promise.resolve(sse(events)()) });
  const tts = createOpenRouterTts({ client, catalog: () => catalog });
  ```

  The catalog is the committed snapshot (`readSnapshot()`), and the task comes from `resolveTask('tts.speak', …)`. A
  direct adapter gets fakes for `keys`, `log` and `fetch` in the same way.
- **Code that uses a provider.** Give it a fake `TtsProvider` object; `createFakeAi().tts` in `@dawwen/testing`
  answers from `ttsFixtures` with synthetic audio and throws for a text without a fixture.
- **The settings.** `packages/core/src/settings/reply-voice.test.ts`, and the end-to-end flow of Settings → Assistant
  in `apps/mobile/e2e/reply-voice.spec.ts`.
