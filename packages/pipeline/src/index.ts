// SPDX-License-Identifier: AGPL-3.0-only
// Capture pipeline stages: normalize, transcribe, clean up, extract, route, file; and the nudge composer (F3.7).
export {
  MAX_CORRECTIONS,
  MAX_PROJECTS,
  renderRouteRequest,
  resolveRouteAnswer,
  ROUTE_PROMPT_VERSION,
  type RouteCorrection,
  type RouteDecision,
  type RouteHandles,
  type RouteInput,
  type RouteProject,
  type RouteRequest,
  type RouteWorkspace,
} from './context/route-workspace.js';
export {
  CLEANUP_PROMPT_VERSION,
  type CleanupInput,
  type CleanupRequest,
  glossaryLines,
  MAX_GLOSSARY_TERMS,
  renderCleanupRequest,
} from './context/text-cleanup.js';
export {
  CLOSE_DAY_PROMPT_VERSION,
  type CloseDayDateIssue,
  type CloseDayEntry,
  closeDayFallback,
  type CloseDayHandles,
  type CloseDayInput,
  type CloseDayNeed,
  type CloseDayOpenItem,
  type CloseDayPreview,
  type CloseDayPreviewMove,
  type CloseDayRequest,
  type CloseDayResolveOptions,
  type CloseDayTarget,
  type DroppedMove,
  type DroppedReason,
  MAX_CLOSE_DAY_ENTRIES,
  MAX_CLOSE_DAY_OPEN_ITEMS,
  type PlanHandleMap,
  renderCloseDayRequest,
  resolveCloseDayAnswer,
} from './context/close-day.js';
export {
  type Block,
  delimit,
  delimitBlock,
  delimitExternal,
  type DelimitOptions,
  EXTERNAL_TAG,
  isThirdParty,
  outsideExternalBlocks,
  type Provenance,
} from './context/delimit.js';
export {
  type AliasTrust,
  type CorrectionSource,
  findExternalLeaks,
  isFewShotEligible,
  isTrustedAliasForContext,
  isTrustedField,
  type ItemProvenance,
  type Leak,
  type LeakOptions,
  LEAK_RUN,
  RECENT_CAPTURE_CHARS,
  type RecentCapture,
  recentCaptureLine,
  type StoredItem,
  type TaintableField,
} from './context/untrusted.js';
export {
  type ExtractedFields,
  type TrustedSources,
  trustedKeysOf,
  type ValidatedItems,
  validateExtractedItems,
  type Violation,
} from './context/extract-validate.js';
export * from './stt/index.js';
export { predictTurnTier } from './agent/tier.js';
export { EGYPTIAN_LEXICON_VERSIONS, egyptianDates, egyptianSpelling } from './lexicon/egyptian.js';
export {
  type FrancoText,
  type FrancoTextOptions,
  prepassText,
  renderFranco,
} from './text/franco.js';
export {
  MEANING_GUARD_WORDS,
  meaningGuard,
  type MeaningGuardRequest,
} from './text/meaning-guard.js';
export {
  type ConstrainablePerson,
  type ConstrainableItem,
  type ConstraintHandles,
  type ConstraintsSlot,
  constraintsSlotOf,
  type Enforced,
  type EnforceOptions,
  enforceConstraints,
  enforceOnCapture,
  renderConstraints,
} from './context/extract-constraints.js';
export { type AddressForm, type PersonaOptions, renderPersona } from './context/persona.js';
export {
  type ComposeDeps,
  type ComposedNudge,
  composeNudge,
  finishModelNudge,
  MAX_NUDGE_HISTORY,
  MAX_TEMPLATE_DUE,
  MAX_TEMPLATE_TITLE,
  type NudgeComposeInput,
  type NudgeComposeItem,
  type NudgeComposeKind,
  type NudgeComposeTrigger,
  type NudgeFallback,
  type NudgeHistoryEntry,
  NUDGE_PROMPT_VERSION,
  type NudgeReader,
  type NudgeRequest,
  type NudgeText,
  numbersIn,
  renderNudgeRequest,
  renderNudgeTemplate,
  visibleLength,
} from './nudge/compose.js';
export {
  TRY_TASKS,
  type TryRequest,
  tryRequest,
  type TrySample,
  trySamples,
} from './try/samples.js';
