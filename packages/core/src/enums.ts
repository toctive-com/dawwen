// SPDX-License-Identifier: AGPL-3.0-only
// The value sets of the database enums (02-architecture §2.2, §2.3). The schema in packages/db reads them from here.
import { z } from 'zod';
import {
  CAPTURE_FAILURE_CODES,
  CAPTURE_PROCESSING_STATES,
  type CaptureFailureCode,
} from './capture/processing.js';

export const tenantPlanSchema = z.enum(['self']);
export const tenantStatusSchema = z.enum(['active', 'deleting']);

export const localeSchema = z.enum(['ar', 'en']);
export const userRoleSchema = z.enum(['owner', 'member']);
export const userStatusSchema = z.enum(['active', 'disabled']);

export const identityProviderSchema = z.enum(['google', 'apple', 'microsoft']);
export const verificationPurposeSchema = z.enum(['magic_link', 'email_change', 'step_up']);
/** What a WebAuthn challenge was issued for (`auth_challenges`, T0.4-05). Sign-in starts before the tenant is known. */
export const passkeyCeremonySchema = z.enum(['register', 'sign_in', 'step_up']);

export const devicePlatformSchema = z.enum([
  'ios',
  'android',
  'web',
  'macos',
  'windows',
  'linux',
  'watchos',
  'wearos',
]);
/** For diagnostics and tests only. The layout follows the window size, never the device (D-100). */
export const formFactorSchema = z.enum(['phone', 'tablet', 'desktop', 'watch', 'web']);
export const pushProviderSchema = z.enum(['expo', 'webpush', 'none']);
export const deviceScopeSchema = z.enum(['full', 'capture', 'probe']);
export const captureKindSchema = z.enum(['watch', 'share']);

export const numeralsSchema = z.enum(['arab', 'latn']);
export const themeSchema = z.enum(['light', 'dark', 'system']);
/** Not set means neutral phrasing (D-101). */
export const addressGenderSchema = z.enum(['m', 'f']);

export const workspaceKindSchema = z.enum(['business', 'personal']);

/** What a person is to the owner (E4 F4.4). One person can span businesses through `person_workspaces`. */
export const personRelationshipSchema = z.enum([
  'staff',
  'client',
  'supplier',
  'partner',
  'family',
  'other',
]);
/** What an alias names (`entity_aliases`, 02-architecture §2.6). `habit` joins in M6 (T7.3-05). */
export const aliasEntityTypeSchema = z.enum([
  'workspace',
  'project',
  'person',
  'tag',
  'place',
  'goal',
]);
/** The writing of an alias: Arabic letters, Latin letters, or Franco-Arabic (Latin letters with digits for letters). */
export const aliasScriptSchema = z.enum(['arab', 'latn', 'franco']);
/** Who gave an alias: the user (a name, or one they typed), a correction (F2.8) or the pipeline (F2.6). */
export const aliasSourceSchema = z.enum(['user', 'correction', 'pipeline']);
/** `external`: first learned from content that the owner did not write (03-ai §3.4). */
export const aliasProvenanceSchema = z.enum(['owner', 'external']);
/** What a fact of `memory_facts` is about (02-architecture §2.6): a person (F3.6), or a workspace as context. */
export const memorySubjectTypeSchema = z.enum(['person', 'workspace']);
/** `sensitive`: health, religion or politics, stored only by the owner's explicit, confirmed act (D-090). */
export const factSensitivitySchema = z.enum(['normal', 'sensitive']);
/** Facts are suggestions that the owner accepts or rejects; only `accepted` ones are used (D-052). */
export const memoryFactStatusSchema = z.enum(['suggested', 'accepted', 'rejected']);
/** The longest fact, in characters: one sentence about a person, as the owner would say it. */
export const MEMORY_FACT_MAX = 500;
/** What a row of `calendar_overrides` marks (02-architecture §2.7): Ramadan, an Eid, or a day off. */
export const calendarOverrideKindSchema = z.enum([
  'ramadan',
  'eid_fitr',
  'eid_adha',
  'public_holiday',
  'company_day_off',
  'personal_day_off',
]);
/**
 * Where a `calendar_overrides` row comes from: the Umm al-Qura calendar (`computed`), the built-in list of the system
 * tenant (`curated`, D-041), or the owner. A `user` row wins over the others for the same days.
 */
export const calendarOverrideSourceSchema = z.enum(['computed', 'curated', 'user']);
/** The longest name of a `calendar_overrides` row, in characters. */
export const CALENDAR_OVERRIDE_NAME_MAX = 100;
/** Where an external calendar account lives (02 §2.10, E4 F4.6 Behavior 1). */
export const calendarAccountProviderSchema = z.enum(['google', 'microsoft', 'caldav']);
export type CalendarAccountProvider = z.infer<typeof calendarAccountProviderSchema>;
/**
 * The connection of a `calendar_accounts` row (F4.6 Behavior 2): `needs_reconsent` when the provider took the consent
 * back (a testing-mode Google token expired, D-068), `error` after a failure that `last_error` names, `disconnected`
 * from the disconnect until the account's rows are gone (within 24 h, Behavior 7).
 */
export const calendarAccountStatusSchema = z.enum([
  'connected',
  'needs_reconsent',
  'error',
  'disconnected',
]);
export type CalendarAccountStatus = z.infer<typeof calendarAccountStatusSchema>;
/** `read` for conflicts only (D-068); `read_write` for the "Dawwen" calendar and the calendars opted in (D-081). */
export const calendarSyncDirectionSchema = z.enum(['read', 'read_write']);
export type CalendarSyncDirection = z.infer<typeof calendarSyncDirectionSchema>;
/** An imported event as the provider has it (F4.6 Behavior 4): tentative ones are shown hatched. */
export const calendarEventStatusSchema = z.enum(['confirmed', 'tentative', 'cancelled']);
export type CalendarEventStatus = z.infer<typeof calendarEventStatusSchema>;
/** The owner's answer to an invitation (F4.6 Behavior 4); NULL on an event the owner is not invited to. */
export const calendarResponseSchema = z.enum(['accepted', 'tentative', 'declined', 'needs_action']);
export type CalendarResponse = z.infer<typeof calendarResponseSchema>;
/** Who made the provider event of a `calendar_links` row: Dawwen wrote it, or it was imported and promoted. */
export const calendarLinkOriginSchema = z.enum(['dawwen', 'external']);
export type CalendarLinkOrigin = z.infer<typeof calendarLinkOriginSchema>;
/** Names, because the value depends on the theme: `WORKSPACE_COLORS` in packages/ui (F0.2). */
export const workspaceColorSchema = z.enum([
  'red',
  'orange',
  'amber',
  'lime',
  'green',
  'teal',
  'sky',
  'blue',
  'violet',
  'purple',
  'pink',
  'slate',
]);
export type ThemeChoice = z.infer<typeof themeSchema>;
export type WorkspaceColor = z.infer<typeof workspaceColorSchema>;
/** Names of icons in Lucide (lucide.dev). */
export const workspaceIconSchema = z.enum([
  'briefcase',
  'store',
  'utensils',
  'coffee',
  'shopping-cart',
  'truck',
  'factory',
  'hammer',
  'building-2',
  'code',
  'megaphone',
  'camera',
  'palette',
  'scissors',
  'shirt',
  'stethoscope',
  'graduation-cap',
  'plane',
  'car',
  'sprout',
  'wallet',
  'scale',
  'house',
  'user',
  'heart',
]);
export type WorkspaceIcon = z.infer<typeof workspaceIconSchema>;

/** Tasks and follow-ups only (§2.3). `inbox` means that nobody has sorted it yet. */
export const itemStatusSchema = z.enum([
  'inbox',
  'todo',
  'in_progress',
  'waiting',
  'done',
  'cancelled',
  'someday',
]);
export type ItemStatus = z.infer<typeof itemStatusSchema>;
/** 1 is the most important. */
export const itemPrioritySchema = z.literal([1, 2, 3, 4]);
export type ItemPriority = z.infer<typeof itemPrioritySchema>;

// Items and their place (02-architecture §2.3, §2.4, E4 F4.2).
export const itemTypeSchema = z.enum(['note', 'task', 'idea', 'event', 'decision', 'follow_up']);
export type ItemType = z.infer<typeof itemTypeSchema>;
/** How exact a due date is: "آخر الأسبوع" is the last workday of the week with precision `week` (F2.4). */
export const duePrecisionSchema = z.enum(['exact', 'day', 'week', 'month', 'fuzzy']);
export type DuePrecision = z.infer<typeof duePrecisionSchema>;
export const itemEnergySchema = z.enum(['low', 'medium', 'high']);
/** How an item was filed (F2.9). */
export const filingStateSchema = z.enum(['manual', 'auto_filed', 'needs_review', 'confirmed']);
/**
 * Where an item comes from. `external`: from text that the owner did not write (§9.3 rule 2a). `import`: the owner's own
 * data from another app (F0.10).
 */
export const itemProvenanceSchema = z.enum(['user', 'pipeline', 'agent', 'external', 'import']);
export const projectStatusSchema = z.enum(['active', 'paused', 'done', 'archived']);
export type ProjectStatus = z.infer<typeof projectStatusSchema>;
/** What a person is on an item (§2.14.1). That the owner does it is no row. */
export const itemPersonRoleSchema = z.enum([
  'assignee',
  'waiting_on',
  'mentioned',
  'attendee',
  'requester',
]);
/** Where a postponement was made (F5.4). */
export const postponementSourceSchema = z.enum(['ui', 'agent', 'close_day', 'plan']);
/** Who locked a field of an item against the pipeline and the agent (§3.4 rule 6). */
export const fieldLockActorSchema = z.enum(['user']);

// Reminders and notifications (02-architecture §2.8, E4 F4.3).
/** The five daily prayers, in their order (F5.6, `core/time/prayer.ts`). */
export const prayerSchema = z.enum(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);
export type Prayer = z.infer<typeof prayerSchema>;
/** How a reminder's `fire_at` is computed (F4.3 Behavior 4). */
export const reminderRuleSchema = z.enum(['absolute', 'relative_to_due', 'prayer_anchor']);
export type ReminderRule = z.infer<typeof reminderRuleSchema>;
/** `fired` is set by the server only; `snoozed` and `cancelled` by the reminder commands (F4.3 Behavior 7). */
export const reminderStatusSchema = z.enum(['scheduled', 'fired', 'snoozed', 'cancelled']);
export type ReminderStatus = z.infer<typeof reminderStatusSchema>;
/** Every way a notification can reach the owner (F4.3 Behavior 9): Web Push from M2, WhatsApp from M4, desktop from M5. */
export const notifyChannelSchema = z.enum([
  'push',
  'local',
  'web_push',
  'desktop',
  'email',
  'whatsapp',
]);
export type NotifyChannel = z.infer<typeof notifyChannelSchema>;
/** A device sets only `read` and `dismissed` (02 §2.8); the server the rest. */
export const notificationStatusSchema = z.enum(['queued', 'sent', 'failed', 'read', 'dismissed']);
export type NotificationStatus = z.infer<typeof notificationStatusSchema>;
/** One send to one device or address: `sent` when the provider took it, `delivered` on its receipt (Expo). */
export const deliveryStatusSchema = z.enum(['sent', 'delivered', 'failed']);
export type DeliveryStatus = z.infer<typeof deliveryStatusSchema>;
/** What a running timer is for (02 §2.7): a focus session of F5.7, or a manual timer of F6.5. */
export const focusModeSchema = z.enum(['focus', 'timer']);
export type FocusMode = z.infer<typeof focusModeSchema>;
/** `ended` is final; a session that moves to another device ends and a continuation starts (F5.7 Behavior 7). */
export const focusStateSchema = z.enum(['active', 'paused', 'ended']);
export type FocusState = z.infer<typeof focusStateSchema>;
/** How an ended session went (F5.7 Behavior 6): `abandoned` also when it was auto-ended (F5.7 edge cases). */
export const focusOutcomeSchema = z.enum(['done', 'partial', 'abandoned']);
export type FocusOutcome = z.infer<typeof focusOutcomeSchema>;
/**
 * Where a span of `time_entries` comes from (02 §2.7, E6 F6.5 Behavior 1): a timer or a retroactive log (`manual`), a
 * focus session (`focus`, F5.7), a calendar event (`calendar`, F4.6) or the inference job (`inferred`). On overlap the
 * earlier one wins (F6.5 Behavior 5).
 */
export const timeEntrySourceSchema = z.enum(['manual', 'focus', 'inferred', 'calendar']);
export type TimeEntrySource = z.infer<typeof timeEntrySourceSchema>;
/**
 * What a scheduled run starts (02 §7.2). One value per owner, added with its job: `reminder` (F4.3, rule_id = the
 * reminder); `nudge` (F3.7, rule_id = the `nudge_rules` row, `payload.kind` its kind); the briefs, plans and reviews
 * add theirs (F5.1, F5.2, F6.1).
 */
export const scheduledRunKindSchema = z.enum(['reminder', 'nudge']);
export type ScheduledRunKind = z.infer<typeof scheduledRunKindSchema>;
/**
 * The kinds of `nudge_rules` (02 §2.8), the complete list: new values only through §2.14. One rule per kind and user; the
 * worker's trigger of a kind (F3.7 Behavior 1) comes with the feature that owns it.
 */
export const nudgeKindSchema = z.enum([
  'morning_brief',
  'day_close',
  'postponement',
  'starving_goal',
  'waiting_for_overdue',
  'orphan_tasks',
  'weekly_review',
  'conflict',
  'capacity_drift',
  'monthly_letter',
  'timer_forgotten',
  'habit_checkin',
  'season_review',
  'ramadan_confirm',
  'future_letter_delivery',
  'wrapped_ready',
  'deadline_risk',
  'review_inbox',
]);
export type NudgeKind = z.infer<typeof nudgeKindSchema>;

// Review of what the pipeline understood, and intents against server-owned capture state (02 §2.5, §3.4 rule 12, F2.9).
/**
 * What became of one extracted item (`extraction_items.decision`, server-owned). `accepted`: the owner accepted it in
 * review (F2.9, §2.14.3). The type exists before its table (T2.3-04) so that no later task edits it in parallel.
 */
export const extractionDecisionSchema = z.enum([
  'auto_filed',
  'needs_confirmation',
  'accepted',
  'rejected',
  'merged',
]);
export type ExtractionDecision = z.infer<typeof extractionDecisionSchema>;
/** What the owner decided on a review card (`review.decide`); `answer` picks a clarification option. */
export const reviewDecisionSchema = z.enum(['accept', 'reject', 'edit', 'answer']);
export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;
/** Set by the server: `rejected` when the item was decided already, `superseded` when a later decision replaced it. */
export const extractionReviewStatusSchema = z.enum(['applied', 'rejected', 'superseded']);
export type ExtractionReviewStatus = z.infer<typeof extractionReviewStatusSchema>;
/** The command behind a capture request: reprocess and retry, return to review, report the audio missing (F1.2). */
export const captureRequestKindSchema = z.enum([
  'reprocess',
  'needs_review',
  'retry',
  'audio_missing',
]);
export type CaptureRequestKind = z.infer<typeof captureRequestKindSchema>;
/** Set by the server: `queued` until the pipeline job runs it. */
export const captureRequestStatusSchema = z.enum(['queued', 'applied', 'rejected']);
export type CaptureRequestStatus = z.infer<typeof captureRequestStatusSchema>;

/** Who caused a group of changes (§2.9). Set by the server. */
export const actionSourceSchema = z.enum(['ui', 'agent', 'pipeline', 'whatsapp', 'system']);

export const securityOutcomeSchema = z.enum(['success', 'failure', 'blocked']);
export const securityEventKindSchema = z.enum([
  'auth.sign_in',
  'auth.sign_in_failed',
  'auth.magic_link_verify_failed',
  'auth.refresh_reuse_revoked',
  'auth.logout',
  'auth.passkey_registered',
  'auth.passkey_removed',
  'auth.oauth_linked',
  'auth.oauth_unlinked',
  'auth.email_changed',
  'auth.step_up_verified',
  'auth.step_up_failed',
  'auth.signing_key_rotated',
  'auth.new_device_sign_in',
  'device.revoked',
  'device.capture_credential_issued',
  'device.capture_credential_revoked',
  'device.capture_credential_rejected',
  'device.probe_credential_issued',
  'device.probe_credential_rotated',
  'device.probe_credential_rejected',
  'whatsapp.bridge_enabled',
  'whatsapp.bridge_disabled',
  'whatsapp.owner_verified',
  'whatsapp.owner_number_changed',
  'whatsapp.button_payload_rejected',
  'whatsapp.webhook_signature_failed',
  'whatsapp.webhook_channel_mismatch',
  'whatsapp.capture_mode_changed',
  'whatsapp.capture_mode_auto_downgraded',
  'whatsapp.bridge_paired',
  'whatsapp.bridge_repaired',
  'whatsapp.bridge_kill_switch',
  'whatsapp.agent_paused',
  'whatsapp.agent_resumed',
  'whatsapp.agent_allowlist_changed',
  'email.suspicious_rejected',
  'email.inbox_created',
  'email.inbox_rotated',
  'email.inbox_disabled',
  'email.allowed_senders_changed',
  'calendar.account_connected',
  'calendar.account_disconnected',
  'calendar.write_enabled',
  'calendar.write_disabled',
  'meeting.recording_notice_acknowledged',
  'settings.ai_config_changed',
  'settings.privacy_changed',
  'settings.budget_changed',
  'export.requested',
  'export.downloaded',
  'deletion.requested',
  'deletion.cancelled',
  'deletion.executed',
  'person.erased',
  'rate_limit.exceeded',
]);

/**
 * What happened to one channel of a security alert (06-quality §8.3). `pending`: written before the send, and `sent` only
 * once the provider took it. `failed`: the worker tries again for 24 hours. `collapsed`: it went out inside another
 * alert of the same run. `unavailable`: the channel does not exist yet (push, F4.3).
 */
export const alertDeliverySchema = z.enum([
  'pending',
  'sent',
  'collapsed',
  'rate_limited',
  'failed',
  'no_recipient',
  'unavailable',
]);
export type AlertDelivery = z.infer<typeof alertDeliverySchema>;
/** How a security alert reaches its recipient. */
export const alertChannelSchema = z.enum(['email', 'push']);
export type AlertChannel = z.infer<typeof alertChannelSchema>;

// AI models (03-ai §1).
export const aiModelKindSchema = z.enum(['chat', 'embedding', 'transcription', 'speech']);
export type AiModelKind = z.infer<typeof aiModelKindSchema>;
/** The OpenRouter endpoint that serves a model. */
export const aiModelPathSchema = z.enum([
  'chat',
  'embeddings',
  'audio.transcriptions',
  'audio.speech',
]);
export type AiModelPath = z.infer<typeof aiModelPathSchema>;
/** What a call was for. */
export const aiSubjectSchema = z.enum(['capture', 'conversation', 'job']);
export type AiSubject = z.infer<typeof aiSubjectSchema>;
export const aiCallStatusSchema = z.enum(['done', 'failed', 'cancelled']);
export type AiCallStatus = z.infer<typeof aiCallStatusSchema>;
export const aiCostSourceSchema = z.enum(['provider_reported', 'estimated']);
export type AiCostSource = z.infer<typeof aiCostSourceSchema>;
/**
 * What a spend cap covers (02-architecture §2.11): the AI of a tenant, its WhatsApp messages, or the ops traffic of the
 * synthetic tenants (probes, smoke, demos; 06-quality §2.7.1).
 */
export const spendScopeSchema = z.enum(['ai', 'whatsapp', 'ops']);
export type SpendScope = z.infer<typeof spendScopeSchema>;
/** The length of a budget. Only months for now. */
export const budgetPeriodSchema = z.enum(['month']);
export type BudgetPeriod = z.infer<typeof budgetPeriodSchema>;
/** How far the spend of a period is: below 50 %, from 50 %, from 80 % and from 100 % of the cap (03-ai §8.2). */
export const budgetStateSchema = z.enum(['ok', 'warn', 'degraded', 'capped']);
export type BudgetState = z.infer<typeof budgetStateSchema>;

// Captures (02-architecture §2.5, E1). `captureKindSchema` above is the kind of a capture credential, not of a capture.
/** Where a capture came from. Devices send the first ones; the server makes the others (email, WhatsApp, the agent). */
export const captureSourceSchema = z.enum([
  'app_voice',
  'app_text',
  'shortcut',
  'widget',
  'watch',
  'share',
  'desktop_hotkey',
  'car',
  'email',
  'whatsapp',
  'meeting',
  'agent_voice',
  'future_letter',
  'onboarding_test',
]);
export type CaptureSource = z.infer<typeof captureSourceSchema>;
/** What a capture holds: the column `captures.kind`. */
export const captureContentSchema = z.enum(['audio', 'text', 'media', 'link']);
export type CaptureContent = z.infer<typeof captureContentSchema>;
/** Server-owned and monotonic: `pending` → `stored`, or → `failed` → `stored` on a retry; never backwards (§3.5). */
export const uploadStateSchema = z.enum(['pending', 'stored', 'failed']);
export type UploadState = z.infer<typeof uploadStateSchema>;
/** The stage a capture's pipeline is at (§6.2), as `capture/processing.ts` lists them. Server-owned. */
export const processingStateSchema = z.enum(CAPTURE_PROCESSING_STATES);
/** Whose words a capture holds, from the roles of its parts (§9.3). Server-derived. */
export const captureProvenanceSchema = z.enum(['self', 'external', 'mixed']);
export type CaptureProvenance = z.infer<typeof captureProvenanceSchema>;
/** `query`: the cleanup stage found a question for search (F3.5). Server-owned. */
export const captureIntentSchema = z.enum(['capture', 'query']);
/** The role of one part of a capture: the owner's own words, or someone else's content (D-027). */
export const capturePartRoleSchema = z.enum(['self', 'external']);
/** Why a capture failed (02-architecture §2.5): every code of `CAPTURE_FAILURES` (`capture/processing.ts`). */
export const captureFailureCodeSchema = z.enum(
  CAPTURE_FAILURE_CODES as [CaptureFailureCode, ...CaptureFailureCode[]],
);
/**
 * Where a morning brief is on its way (02-architecture §2.7, E5 F5.2 Behavior 1): `scheduled` at T−30, `scripting` and
 * `synthesizing` at T−15, then `ready` with audio, `text_only` when TTS failed or the AI budget is `capped`, or `failed`.
 * Server-owned: only the worker moves it.
 */
export const briefStatusSchema = z.enum([
  'scheduled',
  'scripting',
  'synthesizing',
  'ready',
  'text_only',
  'failed',
]);
export type BriefStatus = z.infer<typeof briefStatusSchema>;
/**
 * Whose content a generated row (a brief, a plan, a review) was made from (02-architecture §9.3 rule 2a): `external`
 * when any of its inputs came from someone else's text. Server-owned.
 */
export const contentProvenanceSchema = z.enum(['self', 'external']);
export type ContentProvenance = z.infer<typeof contentProvenanceSchema>;
