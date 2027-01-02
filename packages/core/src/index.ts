// SPDX-License-Identifier: AGPL-3.0-only
// Pure domain. No I/O, no environment access, and the clock is always injected.
export * from './capture/autocomplete.js';
export * from './capture/inline-tokens.js';
export * from './capture/commands.js';
export * from './capture/constraints.js';
export * from './capture/limits.js';
export * from './capture/processing.js';
export * from './capture/save.js';
export * from './commands/index.js';
export { type DeepLink, parseDeepLink } from './deep-link.js';
export { EnvError, parseEnv } from './env.js';
export { ERROR_CODES, type ErrorCode } from './errors.js';
export * from './enums.js';
export { type Problem, problemSchema } from './problem.js';
export { createIdGenerator, deterministicId, type IdSource } from './ids.js';
export { instantSchema } from './instant.js';
export * from './time/prayer.js';
export * from './time/recurrence.js';
export * from './time/rrule.js';
export * from './lexicon/index.js';
export { SYSTEM_TENANT_ID } from './tenancy.js';
export { isInWindow, type SyncWindow, windowEdges } from './sync/window.js';
export * from './sync/upload.js';
export { updateSettings } from './settings/update.js';
export { type FeatureFlag, featureFlagSchema } from './flags.js';
export { setAiTaskConfig } from './settings/ai-config.js';
export { setDeviceLocale } from './settings/device-locale.js';
export { readFlags, setFlag } from './settings/flags.js';
export { enableDebugBodies, updateSecurity } from './settings/guarded.js';
export { setSpeechProvider } from './settings/speech-providers.js';
export {
  SETTINGS_SECTION_IDS,
  SETTINGS_SECTIONS,
  type SettingsSearchEntry,
  type SettingsSearchHit,
  type SettingsSection,
  searchSettings,
  settingsSectionOf,
} from './settings/sections.js';
export {
  REPLY_SPEEDS,
  REPLY_VOICES,
  type ReplySpeed,
  type ReplyVoice,
  replyVoicesOf,
} from './settings/reply-voice.js';
export { effectiveWorkWeek, type WorkHours, type WorkWeek } from './settings/work-week.js';
export {
  azureRegionSchema,
  type GroupPatch,
  type GroupSettings,
  mergeSettings,
  readSettings,
  REPLY_VOICE_MODES,
  type ReplyVoiceMode,
  SETTINGS_GROUPS,
  type SettingsGroup,
  SPEECH_PROVIDERS,
  type SpeechProvider,
} from './settings/groups.js';
export {
  DOGFOOD_TAG,
  DOGFOOD_TEMPLATE,
  type DogfoodNoteDraft,
  dogfoodNoteDraft,
  githubIssueDraftUrl,
  REPORT_ID_KEYS,
  REPORT_REPOSITORY_URL,
  type ReportIdKey,
  type ReportIds,
  reportIdLines,
  reportIdsOf,
} from './settings/report-problem.js';
export * from './media/spool.js';
export * from './aliases.js';
export * from './alias-commands.js';
export * from './items.js';
export * from './items/commands.js';
export * from './items/create.js';
export * from './items/locks.js';
export * from './items/postpone.js';
export * from './items/priority.js';
export * from './planning/candidates.js';
export * from './planning/energy.js';
export * from './planning/postponement.js';
export * from './planning/prefs.js';
export * from './items/split-merge.js';
export * from './items/status-machine.js';
export * from './items/subtasks.js';
export * from './focus/row.js';
export * from './reminders.js';
export * from './reminders/commands.js';
export * from './reminders/intent.js';
export * from './reminders/rules.js';
export * from './corrections.js';
export * from './review.js';
export * from './tags/commands.js';
export * from './tags/hashtags.js';
export * from './people.js';
export * from './people/commands.js';
export * from './memory/commands.js';
export * from './memory/sensitivity.js';
export * from './people/merge.js';
export * from './briefs/commands.js';
export * from './briefs/row.js';
export * from './notifications/commands.js';
export * from './notifications/inbox.js';
export * from './notifications/nudges.js';
export * from './notifications/nudge-schedule.js';
export * from './project-commands.js';
export * from './workspaces.js';
export * from './workspace-commands.js';
export * from './routing/score.js';
export * from './routing/vocabulary.js';
export * from './sort-key.js';
export * from './shell/index.js';
export {
  AUTHORED_TABLES,
  OWNED_TABLES,
  DEVICE_NATURAL_KEYS,
  DEVICE_ROWS,
  type DeviceNaturalKey,
  type DeviceTable,
  NORMALIZED_COLUMNS,
} from './sync/rows.js';
export * from './calendar/index.js';
export * from './time/index.js';
export * from './speech/index.js';
export * from './views/index.js';
export {
  type AgentCueWords,
  createTierPredictor,
  type PredictTierInput,
  type TierClass,
  tierClassOf,
  type TierCue,
  type TierCueKind,
  type TierPerson,
  type TierPrediction,
  type TierPredictorDeps,
  type TierWorkspace,
} from './agent/predict-tier.js';
export { AGENT_RISKS, type AgentRisk, BULK_THRESHOLD, maxAgentRisk } from './agent/risk.js';
export {
  CONFIRMATION_TTL_MS,
  confirmationExpiresAt,
  type Decision,
  type DecisionRequest,
  type DecisionResult,
  decideToolCall,
  entityRefOf,
  isConfirmationExpired,
  TERMINAL_TOOL_CALL_STATUSES,
  TOOL_CALL_EVENTS,
  TOOL_CALL_MOVES,
  TOOL_CALL_STATUSES,
  TOOL_CALL_TRANSITIONS,
  type ToolCallEvent,
  type ToolCallStatus,
  toolCallStatusSchema,
  type ToolCallTransition,
  transitionToolCall,
} from './agent/confirmation.js';
export { normalizeArabic } from './text/normalize.js';
export { numbersIn, toWesternDigits } from './text/digits.js';
export { prepassArabic } from './text/prepass.js';
export {
  type FrancoAlias,
  francoDigitsToArabic,
  type FrancoRendered,
  type FrancoRenderOptions,
  type FrancoRenderRule,
  type FrancoRenderSpan,
  type FrancoRenderToken,
  type FrancoRendering,
  francoToArabic,
  type FrancoUnrendered,
} from './text/franco-to-arabic.js';
export {
  createSpellingFold,
  type SpellingFamily,
  type SpellingFold,
} from './text/spelling-fold.js';
export {
  checkMeaning,
  type MeaningGlossaryTerm,
  type MeaningGuardDeps,
  type MeaningGuardInput,
  type MeaningGuardWords,
  type MeaningLoss,
  type MeaningName,
  type MeaningReplacement,
  type MeaningVerdict,
  PROTECTED_CLASSES,
  type ProtectedClass,
} from './text/meaning-guard.js';
export { type AliasScript, detectScript } from './text/script.js';
export {
  consonantSigns,
  foldWords,
  queryKeys,
  SEARCH_KEYS_VERSION,
  searchKeys,
  stemWord,
  type WordKeys,
  wordKeys,
} from './text/search.js';
export { kunyaOf, normalizePersonName } from './text/person-name.js';
export {
  type Canonical,
  type CanonMap,
  canonicalizeForChecks,
  KNOWN_TLDS,
  toOriginalRange,
} from './text/canonical.js';
export {
  findUnsafeSpans,
  removeSpans,
  trustedDetails,
  type UnsafeKind,
  type UnsafeSpan,
  untrustedSpans,
} from './text/unsafe.js';
export {
  type BodyLine,
  type BodySegment,
  bodyLines,
  bodySegments,
  type ChecklistMark,
  insertChecklistRowAfter,
  replaceChecklistLabel,
  replaceSegment,
  toggleChecklistText,
} from './text/body.js';
export { normalizeMention, type PersonMention, withoutArticle } from './text/mention.js';
export { type PersonTitle } from './text/titles.js';
export {
  ALIAS_VARIANT_WEIGHTS,
  type AliasVariant,
  type AliasVariantKind,
  aliasVariants,
  MAX_ALIAS_VARIANTS,
  SYNCED_ALIAS_MIN_WEIGHT,
} from './text/alias-variants.js';
export { NAME_SPELLINGS, type NameSpelling, NICKNAMES } from './lexicon/names.js';
export { DEFAULT_PHONE_REGION, normalizePhone, type PhoneResult } from './phone.js';
