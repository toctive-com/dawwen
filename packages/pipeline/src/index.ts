// SPDX-License-Identifier: AGPL-3.0-only
// Capture pipeline stages: normalize, transcribe, clean up, extract, route, file.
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
export { type DelimitOptions, type Provenance } from './context/delimit.js';
export * from './stt/index.js';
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
