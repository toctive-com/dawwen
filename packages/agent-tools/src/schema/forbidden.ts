// SPDX-License-Identifier: AGPL-3.0-only
// Tier T4 of 03-ai §7.1, "Forbidden to agent": account deletion, data export, API keys, budget, AI config, privacy
// settings and adapter enablement are never tools, only screens (E0 F0.9 "Permissions", E3 F3.2 Behavior 2 "Not tools").
// The tool registry (T3.2-01) checks every tool against this list, and its CI test (T3.2-09) fails on a tool that runs a
// forbidden command or touches a forbidden table or column. Client-safe: it names things and imports no server code.
import type { AnyCommand, Touches } from '@dawwen/core';

/** What the check needs of a tool: its name and, for a tool that writes, the command it runs. */
export interface ToolLike {
  name: string;
  command?: Pick<AnyCommand, 'name' | 'touches'>;
}

/**
 * Commands that are T4 as a whole. `settings.update` is here because it also writes privacy settings
 * (`ai_prefs.qa_include_conversations`, D-047; push previews, D-043): a tool that changes a setting for the owner (the
 * setup interview's `setup.apply`, F4.7) runs a narrower command of its own, never the general one.
 */
export const T4_COMMANDS: readonly string[] = Object.freeze([
  // AI config (F0.9 AI models).
  'ai.setTaskConfig',
  // Keys and adapters: the direct speech providers and their keys (F0.9 Speech providers).
  'settings.setSpeechProvider',
  // Privacy: the logging of model inputs (D-030).
  'settings.enableDebugBodies',
  // Privacy and the account: app lock and the strong factor for new devices (D-045, D-109).
  'settings.updateSecurity',
  // Unfinished features and adapters that the owner turns on.
  'settings.setFlag',
  'settings.update',
]);

/**
 * Tables that hold T4 settings or secrets. Some are not built yet; they are listed now so that the tool that first
 * touches one fails at once. The account and its devices are F0.4's and F0.10's screens.
 */
export const T4_TABLES: readonly string[] = Object.freeze([
  // API keys (and the tokens of the adapters below).
  'tenant_secrets',
  // AI config and its catalog.
  'ai_task_config',
  'ai_model_catalog',
  // Budget.
  'ai_budgets',
  // Privacy: retention of audio, transcripts and agent history (D-046, D-047).
  'retention_policies',
  // Adapter enablement: WhatsApp, email-in and calendar accounts.
  'whatsapp_channels',
  'email_inboxes',
  'calendar_accounts',
  // The account: sign-in, sessions and passkeys, the user row, its deletion and its export.
  'users',
  'auth_sessions',
  'auth_passkeys',
  'auth_identities',
  'export_jobs',
  'deletion_requests',
]);

/** Columns of `user_settings` that only guarded, online, owner commands write (02 §2.14.2). */
export const T4_SETTINGS_COLUMNS: readonly string[] = Object.freeze([
  'security_prefs',
  'feature_flags',
]);

/** Why a tool is T4, or undefined when it may be offered to the agent. */
export function t4ReasonOf({ name, command }: ToolLike): string | undefined {
  if (!command) return undefined;
  if (T4_COMMANDS.includes(command.name)) return `${name} runs ${command.name}, a T4 command`;
  for (const [table, columns] of Object.entries(command.touches as Touches)) {
    if (T4_TABLES.includes(table)) return `${name} writes ${table}, a T4 table`;
    const column =
      table === 'user_settings' && columns.find((one) => T4_SETTINGS_COLUMNS.includes(one));
    if (column) return `${name} writes user_settings.${column}, a T4 setting`;
  }
  return undefined;
}

/** The tools of a catalog that must not be in it, each with the reason. Empty for a catalog the agent may see. */
export const t4ToolsIn = (tools: readonly ToolLike[]): string[] =>
  tools.flatMap((tool) => t4ReasonOf(tool) ?? []);
