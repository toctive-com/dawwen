// SPDX-License-Identifier: AGPL-3.0-only
// Every setting of a user that is not a column of `user_settings`, with its default (02-architecture §2.14.2).
import { z } from 'zod';
import type { Json } from '../commands/repo.js';
import { featureFlagSchema } from '../flags.js';
import { instantSchema } from '../instant.js';
import { guarded, map, mergeFields, object, type Patch, patchSchema } from './fields.js';
import { type Fields, readFields, type Settings, value, type ValueField } from './fields.js';

const yes = value(z.boolean(), true);
const no = value(z.boolean(), false);
const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const minutes = (fallback: number) => value(whole(0, 240), fallback);
const text = (max: number) => z.string().trim().min(1).max(max);

/** Local time of the user, `HH:MM`. */
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/** 0 is Sunday, as in `Date.getDay()`. */
const weekdaySchema = whole(0, 6);
const daysSchema = z
  .array(weekdaySchema)
  .max(7)
  .refine((days) => new Set(days).size === days.length);
export const someDaysSchema = daysSchema.refine((days) => days.length > 0);
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

/** An end before the start is after midnight, such as a restaurant that closes at 02:00. */
const spanSchema = z
  .strictObject({ start: timeSchema, end: timeSchema })
  .refine(({ start, end }) => start !== end);
export const weeklySpansSchema = z
  .array(
    z
      .strictObject({ days: someDaysSchema, start: timeSchema, end: timeSchema })
      .refine(({ start, end }) => start !== end),
  )
  .max(21);

/** One level per hour of the day. */
const energySchema = z.array(z.enum(['high', 'medium', 'low', 'off'])).length(24);
type Energy = z.infer<typeof energySchema>[number];
const hours = (count: number, level: Energy): Energy[] => Array<Energy>(count).fill(level);
/** The preset «عادي» of F5.5, inside the default work hours. */
const USUAL_ENERGY = [
  ...hours(9, 'off'),
  ...hours(1, 'medium'),
  ...hours(3, 'high'),
  ...hours(1, 'medium'),
  ...hours(2, 'low'),
  ...hours(5, 'medium'),
  ...hours(3, 'off'),
];

const reviewSlotSchema = z.discriminatedUnion('anchor', [
  z.strictObject({ weekday: weekdaySchema, anchor: z.literal('time'), time: timeSchema }),
  z.strictObject({
    weekday: weekdaySchema,
    /** `dhuhr` on a Friday means after Jumu'ah. */
    anchor: z.enum(['dhuhr', 'asr', 'maghrib', 'isha']),
    offset_min: whole(-240, 240),
    /** Used when the religious features are off. */
    fallback_time: timeSchema,
  }),
]);

/** The providers of speech that Dawwen calls directly (03-ai §3.1). Their keys are never here: `tenant_secrets`. */
export const SPEECH_PROVIDERS = ['elevenlabs', 'azure', 'google', 'soniox'] as const;
export type SpeechProvider = (typeof SPEECH_PROVIDERS)[number];
/** When the agent speaks its replies (F3.3 Behavior 1): to voice turns, in car mode and for the brief; always; never. */
export const REPLY_VOICE_MODES = ['auto', 'always', 'never'] as const;
export type ReplyVoiceMode = (typeof REPLY_VOICE_MODES)[number];

/** An Azure region such as `westeurope`. It becomes part of a host name, so nothing else passes. */
export const azureRegionSchema = z.string().regex(/^[a-z][a-z0-9]{2,30}$/);

/** Only the API changes these, for the owner (`settings.setSpeechProvider`): the server routes by them. */
const off = guarded(z.boolean(), false);

/** The limit for filing without a question. Null: the limit of `filing_autonomy` (F2.9). */
const confidence = value(z.number().min(0).max(1).nullable(), null);

const time_prefs = {
  work_days: value(someDaysSchema, EVERY_DAY),
  /** Hours on a day that is not in `work_days` have no effect. */
  work_hours: value(weeklySpansSchema, [{ days: EVERY_DAY, start: '09:00', end: '21:00' }]),
  week_start: value(weekdaySchema, 6),
  day_rollover: value(z.enum(['fajr', 'midnight']), 'fajr'),
  prayer_method: value(z.enum(['egyptian']), 'egyptian'),
  /** R03 (F2.4): `ask` always asks which of the two readings of 7–11 is meant. */
  bare_hour_policy: value(z.enum(['waking_window', 'ask']), 'waking_window'),
  week_end_convention: value(z.enum(['last_workday']), 'last_workday'),
  month_end_convention: value(z.enum(['calendar']), 'calendar'),
} as const satisfies Fields;

const planning_prefs = {
  slack_pct: value(whole(0, 80), 20),
  default_estimate_min: value(whole(5, 480), 30),
  plan_auto_commit: value(z.enum(['off', 'offer', 'on']), 'offer'),
  plan_weekends: value(z.enum(['off', 'personal_only', 'full']), 'personal_only'),
  /** Null: the work days. */
  brief_days: value(daysSchema.nullable(), null),
  brief_time: value(timeSchema, '08:00'),
  brief_weather: no,
  close_day_time: value(timeSchema, '21:30'),
  postpone_threshold: value(whole(2, 20), 3),
  postpone_police: yes,
  focus_default_min: value(whole(5, 240), 50),
  focus_pause_at_prayer: yes,
  energy_profile: value(energySchema, USUAL_ENERGY),
  weekly_review_slot: value(reviewSlotSchema, {
    weekday: 5,
    anchor: 'dhuhr',
    offset_min: 90,
    fallback_time: '14:00',
  }),
} as const satisfies Fields;

const notify_prefs = {
  nudge_level: value(z.enum(['off', 'low', 'normal']), 'normal'),
  quiet_hours: value(z.union([z.literal('off'), spanSchema]), { start: '23:00', end: '07:00' }),
  nudge_windows: value(weeklySpansSchema, [{ days: EVERY_DAY, start: '09:00', end: '22:00' }]),
  push_previews: value(z.enum(['full', 'minimal']), 'full'),
  push_max_per_day: value(whole(0, 100), 12),
  system_push_max_per_day: value(whole(0, 100), 6),
  capture_confirm_push: yes,
  capture_confirm_individual_max: value(whole(0, 100), 3),
  long_content_channels: value(
    z
      .array(z.enum(['email', 'whatsapp_self']))
      .refine((channels) => new Set(channels).size === channels.length),
    [],
  ),
  monthly_letter_include_text: no,
} as const satisfies Fields;

/**
 * The Jumu'ah block starts 15 min before Dhuhr (F5.6 Behavior 4), so it is never shorter. The wire schema stays 0–240,
 * because apps that are not updated yet upload values under 15: such a change is stored as 15, and a row written
 * before the floor reads as 15 (not as the 60 of the default). The settings page offers 15 and up.
 */
export const JUMUAH_BLOCK_MIN_FLOOR = 15;
const atLeastFloor = (minutes: number) => Math.max(JUMUAH_BLOCK_MIN_FLOOR, minutes);
const jumuahMinutes: ValueField<number> = {
  kind: 'value',
  schema: whole(0, 240).transform(atLeastFloor),
  default: 60,
  change: whole(0, 240),
  store: atLeastFloor,
};

const religious_prefs = {
  /** Each needs also `religious_features_enabled` (D-038). */
  features: object({
    prayer_anchors: yes,
    prayer_display: yes,
    jumuah_block: yes,
    ramadan_mode: yes,
    habit_templates: yes,
    ramadan_stats: yes,
  }),
  prayer_buffer_min: object({
    fajr: minutes(15),
    dhuhr: minutes(15),
    asr: minutes(15),
    maghrib: minutes(15),
    isha: minutes(15),
  }),
  prayer_quiet_min: minutes(15),
  jumuah_block_min: jumuahMinutes,
  ramadan_mode: value(z.enum(['auto', 'on', 'off']), 'auto'),
  ramadan_profile: object({
    /** Null: not set up, so the usual hours and energy apply. */
    work_hours: value(weeklySpansSchema.nullable(), null),
    energy_profile: value(energySchema.nullable(), null),
    brief_time: value(timeSchema, '10:00'),
    close_day_time: value(timeSchema, '23:30'),
    capacity_factor: value(z.number().min(0.1).max(1), 0.75),
    /** Null: the last ten nights are like the rest. */
    last_ten_capacity_factor: value(z.number().min(0.1).max(1).nullable(), null),
    iftar_quiet: object({ before_min: minutes(45), after_min: minutes(60) }),
    taraweeh: object({ enabled: yes, duration_min: minutes(90) }),
    suhoor_offset_min: minutes(60),
    /** Work hours per workspace id. */
    per_workspace: map(z.uuid(), weeklySpansSchema),
  }),
} as const satisfies Fields;

const ai_prefs = {
  filing_autonomy: value(z.enum(['cautious', 'balanced', 'autonomous']), 'cautious'),
  /** When the user answered the one suggestion to relax `filing_autonomy` (D-080). */
  autonomy_suggested_at: value(instantSchema.nullable(), null),
  confidence_overrides: object({
    type: confidence,
    workspace: confidence,
    when: confidence,
    people: confidence,
  }),
  agent_reply_voice: value(z.enum(REPLY_VOICE_MODES), 'auto'),
  /** Null: the voice that the product uses now. */
  tts_voice: value(text(100).nullable(), null),
  tts_speed: value(z.number().min(0.5).max(2), 1),
  agent_tone: value(z.enum(['masri']), 'masri'),
  address_form: value(z.enum(['enta', 'hadretak']), 'enta'),
  qa_include_conversations: no,
  /**
   * Direct speech providers (F0.9, T0.9-09). Only the owner's row counts: the server reads it to decide which
   * provider-qualified ids a chain may use. A provider is used only while it is on and has a key.
   */
  speech_providers: object({
    elevenlabs: object({ enabled: off }),
    azure: object({ enabled: off, region: guarded(azureRegionSchema.nullable(), null) }),
    google: object({ enabled: off }),
    soniox: object({ enabled: off }),
  }),
  /** Keeps what is sent to the models for a week (D-030). Off is always possible; on needs a fresh sign-in. */
  debug_bodies: guarded(z.boolean(), false, z.literal(false)),
} as const satisfies Fields;

const capture_prefs = {
  local_keep_days: value(whole(0, 365), 7),
  auto_stop_silence_s: value(z.number().min(1.5).max(4), 2),
  car: object({
    mic: value(z.enum(['phone', 'bluetooth']), 'phone'),
    read_reminders: no,
    bt_device_ids: value(z.array(text(200)).max(20), []),
  }),
  widget_titles: object({ home: yes, lock: no }),
  desktop: object({
    /** Null: the shortcut of the operating system's default (F1.8). */
    hotkey_text: value(text(50).nullable(), null),
    hotkey_voice: value(text(50).nullable(), null),
    autostart: no,
    close_to_tray: yes,
  }),
  /** Null: the legal notice was not read yet, so no meeting can be recorded (D-054). */
  meeting_recording_notice: value(
    z.strictObject({ acknowledged_at: instantSchema, notice_version: whole(1, 32_767) }).nullable(),
    null,
  ),
  unknown_sender_reply: object({
    enabled: yes,
    /** Null: the standard text in the user's language. */
    text: value(text(1000).nullable(), null),
    alt_contact: value(text(200).nullable(), null),
  }),
  notify_unknown_senders: yes,
  /**
   * Says «تمام، اتسجّلت» when a capture is saved outside car mode, which always says it (F0.9 Accessibility & feedback,
   * F1.9). Synced, unlike the other choices of that section, which stay on each device.
   */
  spoken_confirmations: no,
} as const satisfies Fields;

/** Who holds the phone could switch these off, so a change needs a fresh sign-in (§4.2, T0.4-17). */
const security_prefs = {
  app_lock: guarded(z.boolean(), true),
  app_lock_after_min: guarded(whole(0, 60), 5),
  lock_screen_capture: guarded(z.boolean(), true),
  new_device_strong_factor: guarded(z.boolean(), false),
} as const satisfies Fields;

const portfolio_prefs = {
  hidden_workspace_ids: value(z.array(z.uuid()).max(200), []),
  card_order: value(z.enum(['urgency', 'manual']), 'urgency'),
  hide_personal_in_work_hours: no,
} as const satisfies Fields;

const stepsSchema = z.array(text(50)).max(50);
const shell_prefs = {
  onboarding: object({
    /** Version of the list of steps. */
    v: value(whole(1, 1000), 1),
    current_step: value(text(50).nullable(), null),
    done: value(stepsSchema, []),
    skipped: value(stepsSchema, []),
  }),
  today_dismissals: map(
    text(100),
    z.union([
      z.strictObject({ mode: z.literal('day'), until: instantSchema }),
      z.strictObject({ mode: z.literal('permanent') }),
    ]),
  ),
  /** Null: `users.display_name`. */
  addressed_name: value(text(100).nullable(), null),
} as const satisfies Fields;

/** Read with `readFlags`, changed with `settings.setFlag`. */
const feature_flags = {
  flags: map(featureFlagSchema, z.boolean()),
} as const satisfies Fields;

/** The groups by the name of their column. */
export const SETTINGS_GROUPS = {
  time_prefs,
  planning_prefs,
  notify_prefs,
  religious_prefs,
  ai_prefs,
  capture_prefs,
  security_prefs,
  portfolio_prefs,
  shell_prefs,
  feature_flags,
} as const;

export type SettingsGroup = keyof typeof SETTINGS_GROUPS;
export type GroupSettings<G extends SettingsGroup> = Settings<(typeof SETTINGS_GROUPS)[G]>;
export type GroupPatch<G extends SettingsGroup> = Patch<(typeof SETTINGS_GROUPS)[G]>;

/** The settings of a group from the column of `user_settings`. Never fails: the default replaces a wrong value. */
export const readSettings = <G extends SettingsGroup>(group: G, stored: unknown) =>
  readFields<Fields>(SETTINGS_GROUPS[group], stored) as GroupSettings<G>;

export const groupPatchSchema = <G extends SettingsGroup>(
  group: G,
  options?: { guarded?: boolean },
) => patchSchema<Fields>(SETTINGS_GROUPS[group], options) as unknown as z.ZodType<GroupPatch<G>>;

/** The new value of the column. The first group with a version 2 adds the upgrade of older rows here. */
export const mergeSettings = (
  group: SettingsGroup,
  stored: unknown,
  patch: Record<string, Json>,
): Json => ({ v: 1, ...mergeFields(SETTINGS_GROUPS[group], stored, patch) });
