// SPDX-License-Identifier: AGPL-3.0-only
// AI providers, the per-task model registry and cost accounting.
export { type CatalogCache, startCatalogCache } from './catalog/cache.js';
export { fetchCatalog } from './catalog/openrouter.js';
export {
  readCatalog,
  readSnapshot,
  seedCatalog,
  type Snapshot,
  syncCatalog,
} from './catalog/store.js';
export { TASK_KEYS, type TaskKey, TASKS } from './registry/defaults.js';
export {
  checkOverride,
  type DescribeOptions,
  describeTask,
  type Layer,
  type MissingDefault,
  missingDefaults,
  type ModelProblem,
  type ModelState,
  type OverrideCheck,
  type OverrideIssue,
  type OverrideIssueKind,
  type TaskConfigView,
} from './registry/describe.js';
export { type Overrides, parseAiEnv } from './registry/env.js';
export {
  budgetFallbackSchema,
  fallbacksSchema,
  modelSchema,
  type Override,
  overrideSchema,
  paramsSchema,
  type Routing,
} from './registry/override.js';
export {
  type Layers,
  type OverrideSource,
  type Resolution,
  type ResolvedTask,
  type ResolveOptions,
  type ResolveProblem,
  resolveTask,
  whyNot,
} from './registry/resolve.js';
export {
  type EvalScore,
  type EvalScores,
  evalScoresFileSchema,
  evalScoresOf,
  readEvalScores,
} from './registry/scores.js';
export { readTenantOverride, type TenantOverride } from './registry/tenant.js';
export * from './registry/types.js';
export {
  type AiClient,
  type ChatAnswer,
  type ChatRequest,
  type ClientOptions,
  createAiClient,
} from './client/client.js';
export { AiError, type AiErrorCode } from './client/errors.js';
export { acrossAdapters, routableModels } from './client/call.js';
export type {
  Granularity,
  Transcription,
  TranscriptionAnswer,
  TranscriptionFields,
  TranscriptionRequest,
} from './client/transcription.js';
export {
  charsOf,
  SPEECH_IDLE_MS,
  type SpeechAnswer,
  speechBody,
  speechCostOf,
  type SpeechFields,
  type SpeechFormat,
  type SpeechRequest,
  type SpeechUsage,
} from './client/speech.js';
export {
  createHedging,
  type HedgeHistory,
  type Hedging,
  type HedgingOptions,
} from './client/hedging.js';
export type { AssistantMessage, Message, Part, Tool } from './client/request.js';
export { createUsageLog, type HistoryOptions, readHedgeHistory } from './usage/store.js';
export {
  cairoDayBounds,
  recentCairoDays,
  ROLLUP_ZONE,
  type RollupResult,
  rollupDay,
} from './usage/rollup.js';
export {
  ActivityError,
  type ActivityRow,
  activityRowSchema,
  type ActivitySource,
  compareDay,
  completedUtcDays,
  createOpenRouterActivity,
  type DayComparison,
  DRIFT_FLOOR_USD,
  DRIFT_RATIO,
  type OpenRouterActivityOptions,
  type OurModelCost,
  reconcileDay,
  type ReconcileDayOptions,
  storeComparisons,
  sumOurDay,
  utcDayBounds,
} from './usage/activity.js';
export {
  BUDGET_DEFAULTS,
  type BudgetRoute,
  budgetRoute,
  crossedLevels,
  DEGRADED_TASKS,
  ESCALATION_CAP,
  ESCALATION_RULES,
  type EscalationRefusal,
  type EscalationRule,
  mayEscalate,
  NON_OWNER_CAPTURE_PCT,
  type Pace,
  PACE_TOLERANCE,
  paceOf,
  PAUSED_FROM_DEGRADED,
  speaks,
  stateOf,
} from './budget/policy.js';
export {
  addSpend,
  type Budget,
  BUDGET_ALERT_KIND,
  BUDGET_PACE_KIND,
  type BudgetOptions,
  type BudgetStatus,
  claimEscalation,
  type EscalationGrant,
  readBudget,
  reconcileBudget,
  type SpendChange,
} from './budget/store.js';
export {
  loadPrompt,
  parsePrompt,
  type Prompt,
  PROMPTS_DIR,
  renderPrompt,
} from './prompt/template.js';
export {
  checkMetricText,
  type CheckOptions,
  type Metric,
  METRIC_KEY_MAX,
  type MetricCheck,
  type MetricIssue,
  type MetricNoun,
  metricNounSchema,
  type MetricRender,
  type Metrics,
  metricSchema,
  metricsSchema,
  renderMetricText,
  type RenderOptions,
} from './render/metrics.js';
export { MAX_TRANSCRIPT_CHARS, type SttTranscript, sttTranscriptSchema } from './schemas/stt.js';
export {
  CLEANUP_KINDS,
  CLEANUP_MAX_REPLACEMENTS,
  CLEANUP_MAX_SPANS,
  CLEANUP_REMOVING_KINDS,
  type CleanupKind,
  type CleanupReplacement,
  type CleanupResult,
  cleanupReplacementSchema,
  cleanupResultSchema,
  type FrancoSpan,
  francoSpanSchema,
} from './schemas/cleanup.js';
export {
  PROJECT_HANDLE,
  type RouteResult,
  routeResultSchema,
  WORKSPACE_HANDLE,
} from './schemas/route.js';
export {
  CLOSE_DAY_ACTIONS,
  CLOSE_DAY_MAX_EXTRA_MOVES,
  CLOSE_DAY_MAX_INSIGHT_CHARS,
  CLOSE_DAY_MAX_INSIGHTS,
  CLOSE_DAY_MAX_MOVES,
  CLOSE_DAY_MAX_PERSON_CHARS,
  CLOSE_DAY_MAX_SUMMARY_CHARS,
  CLOSE_DAY_UNDERSTOOD,
  type CloseDayAction,
  type CloseDayExtraMove,
  closeDayExtraMoveSchema,
  type CloseDayMove,
  closeDayMoveSchema,
  type CloseDayResult,
  closeDayResultSchema,
  type CloseDayUnderstood,
  ITEM_HANDLE,
  NO_WHEN,
  PLAN_ENTRY_HANDLE,
} from './schemas/close-day.js';
export {
  NUDGE_MAX_CHARS,
  NUDGE_MAX_CTA,
  NUDGE_MAX_TITLE,
  type NudgeComposeResult,
  nudgeComposeResultSchema,
} from './schemas/nudge.js';
export {
  PERSON_HANDLE,
  SEARCH_DIRECTIONS,
  SEARCH_MAX_PEOPLE,
  SEARCH_MAX_QUERIES,
  SEARCH_MAX_QUERY_CHARS,
  SEARCH_MAX_WORKSPACES,
  type SearchDirection,
  type SearchRewrite,
  searchRewriteSchema,
} from './schemas/search.js';
export {
  MAX_CONTEXT_CHARS,
  MAX_KEYTERM_CHARS,
  MAX_KEYTERMS,
  type ReadAudio,
} from './speech/hints.js';
export {
  createOpenRouterLlmStt,
  OPENROUTER_LLM,
  OPENROUTER_LLM_MAX_SECONDS,
  type OpenRouterLlmOptions,
} from './speech/openrouter-llm.js';
export {
  abilitiesOf,
  createOpenRouterStt,
  OPENROUTER_STT,
  OPENROUTER_STT_LANGUAGE,
  OPENROUTER_STT_MAX_SECONDS,
  OPENROUTER_STT_MODELS,
  type OpenRouterSttOptions,
  type SttModelAbilities,
} from './speech/openrouter-stt.js';
export {
  createOpenRouterTts,
  GEMINI_TTS_VOICES,
  OPENROUTER_TTS,
  OPENROUTER_TTS_MAX_CHARS,
  OPENROUTER_TTS_MODELS,
  OPENROUTER_TTS_PCM_RATE,
  type OpenRouterTtsOptions,
  pcmRateOf,
  TTS_INSTRUCTIONS,
  ttsAbilitiesOf,
  type TtsModelAbilities,
} from './speech/openrouter-tts.js';
export {
  isSpeechProvider,
  MAX_SPEECH_KEY_LENGTH,
  needsRegion,
  SPEECH_PROVIDER_IDS,
  SPEECH_TEST_SENTENCE,
  SPEECH_TEST_MAX_BYTES,
  SPEECH_TEST_TIMEOUT_MS,
  type SpeechProviderId,
  speechKeyKind,
  type SpeechTestFailure,
  type SpeechTestRequest,
  type SpeechTestResult,
  testSpeechProvider,
} from './speech/providers.js';
export {
  createSpeechKeys,
  type ProviderSetup,
  readSpeechSetup,
  type SpeechKey,
  type SpeechKeys,
  usableSpeechProviders,
} from './speech/setup.js';
export {
  assertPrivacy,
  type DirectSttOptions,
  estimatedCost,
  httpFailure,
} from './speech/direct.js';
export {
  AZURE,
  AZURE_API_VERSION,
  AZURE_MAX_SECONDS,
  AZURE_USD_PER_HOUR,
  AZURE_ZDR,
  createAzureStt,
} from './speech/azure.js';
export {
  type Connect,
  createSonioxStt,
  SONIOX,
  SONIOX_LIVE_ZDR,
  SONIOX_MAX_SECONDS,
  SONIOX_USD_PER_HOUR,
  SONIOX_ZDR,
  type SocketLike,
  type SonioxOptions,
} from './speech/soniox.js';
export {
  AUDIO_FORMATS,
  type AudioFormat,
  type AudioRef,
  type LangSpan,
  langSpansOf,
  STT_FLAGS,
  type SttCall,
  type SttCapabilities,
  type SttFlag,
  type SttLang,
  type SttProvider,
  type SttRequest,
  type SttResult,
  type SttFinal,
  type SttPartial,
  type SttSegment,
  type SttStreamEvent,
  type SttStreamFormat,
  type SttStreamRequest,
  type SttTiming,
  type SttWord,
} from './speech/stt.js';
export {
  type CallUsage,
  type LateUsage,
  priceOf,
  type UsageLog,
  type UsageRecord,
  type UsageSubject,
} from './usage/usage.js';
export {
  TTS_FORMATS,
  TTS_SPEED,
  TTS_STYLES,
  type TtsAudio,
  type TtsCall,
  type TtsCapabilities,
  type TtsFormat,
  type TtsProvider,
  type TtsRequest,
  type TtsStream,
  type TtsStyle,
  type TtsVoice,
} from './speech/tts.js';
export {
  checkIdArguments,
  type ExportableTool,
  type ExportedTool,
  exportTool,
  exportTools,
  fromWireName,
  lintDescription,
  toolOfWireName,
  toWireName,
  WIRE_NAME,
} from './tools/export.js';
