// SPDX-License-Identifier: AGPL-3.0-only
// The workspace tools of the agent, server half (E3 F3.2 Behavior 2, E4 F4.1 Behaviors 5-6, T4.1-09).
//
// `workspaces.switch` is a read: it changes no row and writes no action group (F4.1-AC eval "100 % no data writes").
// Its result carries the client directive `set_scope` (`ClientAction` of core), which the device applies to its
// `activeScope`; the runner keeps `agent_conversations.workspace_id` in step from the same outcome (F3.1 Behavior 5).
// The name is resolved before any model, over the names, other spellings and trusted aliases, with the matcher of the
// quick-capture pill (`suggest` of core: the Arabic fold, the article, Franco and sound), so "المطعم", "مطعم" and
// "el mat3am" find one business. The best tier of matches decides: one business switches; several are choices the
// agent asks about with chips; an archived one is an offer to unarchive it (`workspaces.unarchive`, risk `write`).
import {
  type AutocompleteEntity,
  type AutocompleteTier,
  buildAutocompleteIndex,
  type ClientAction,
  isTrustedAlias,
  type Json,
  queryLetters,
  type Row,
  suggest,
  unarchiveWorkspace,
  WORKSPACE_CHOICES_MAX,
  type WorkspaceChip,
  type WorkspaceColor,
  workspaceColorSchema,
  type WorkspaceIcon,
  workspaceIconSchema,
  type WorkspaceSwitchUi,
} from '@dawwen/core';
import { defineTool, type QueryContext } from './define.js';
import { entityRef } from './executor/handles.js';
import {
  listWorkspacesSchema,
  switchWorkspaceSchema,
  unarchiveWorkspaceSchema,
} from './schema/workspaces.js';

/** The most choices a switch asks about: more than fit on one line of chips is not a question. */
export const SWITCH_CHOICES_MAX = WORKSPACE_CHOICES_MAX;
/**
 * The letters a name needs, beyond its article, before a business that only starts with it or sounds like it is
 * switched to without asking: «م», «ال» or "el" is no business (F4.1 Behavior 5). An exact name always counts.
 */
export const SWITCH_GUESS_MIN_LETTERS = 3;
/** Other names of a business the list shows. */
const OTHER_NAMES_SHOWN = 5;

const text = (value: Json | undefined): string => (typeof value === 'string' ? value : '');
const textOrNull = (value: Json | undefined): string | null =>
  typeof value === 'string' ? value : null;

/** A business as the tools read it. */
export interface WorkspaceView {
  id: string;
  name: string;
  nameAlt: string | null;
  kind: 'business' | 'personal';
  /** Null: none of its own, or one this version does not know; the screen picks the default look. */
  color: WorkspaceColor | null;
  icon: WorkspaceIcon | null;
  archived: boolean;
  /** The trusted, unexpired aliases that are not its name or other spelling. */
  otherNames: readonly string[];
}

const viewOf = (row: Row, otherNames: readonly string[] = []): WorkspaceView => ({
  id: text(row['id']),
  name: text(row['name']),
  nameAlt: textOrNull(row['name_alt']),
  kind: row['kind'] === 'personal' ? 'personal' : 'business',
  color: workspaceColorSchema.safeParse(row['color']).data ?? null,
  icon: workspaceIconSchema.safeParse(row['icon']).data ?? null,
  archived: row['archived_at'] !== null && row['archived_at'] !== undefined,
  otherNames,
});

/** In the owner's order (`sort_key`), as the switcher shows them. */
const bySortKey = (a: Row, b: Row): number => {
  const [ka, kb] = [text(a['sort_key']), text(b['sort_key'])];
  if (ka !== kb) return ka < kb ? -1 : 1;
  return text(a['id']) < text(b['id']) ? -1 : 1;
};

/** The live businesses, archived ones too, each with the aliases that may be used to name it. */
export async function readWorkspaces({
  find,
  now,
}: Pick<QueryContext, 'find' | 'now'>): Promise<WorkspaceView[]> {
  const rows = (await find('workspaces', { deleted_at: null })).sort(bySortKey);
  const aliases = new Map<string, string[]>();
  for (const alias of await find('entity_aliases', { entity_type: 'workspace' })) {
    const trusted = isTrustedAlias({
      source: alias['source'] as Parameters<typeof isTrustedAlias>[0]['source'],
      provenance: alias['provenance'] as Parameters<typeof isTrustedAlias>[0]['provenance'],
      confirmed_at: alias['confirmed_at'],
    });
    // A renamed business keeps its old name for 90 days only (F4.1 "Edge cases").
    const expired = alias['expires_at'] !== null && text(alias['expires_at']) <= now;
    if (!trusted || expired) continue;
    const id = text(alias['entity_id']);
    aliases.set(id, [...(aliases.get(id) ?? []), text(alias['alias'])]);
  }
  return rows.map((row) => {
    const own = [row['name'], row['name_alt']];
    const others = [...new Set(aliases.get(text(row['id'])) ?? [])].filter(
      (name) => name !== '' && !own.includes(name),
    );
    return viewOf(row, others);
  });
}

/** What a name resolves to. */
export type WorkspaceMatch =
  | { kind: 'found'; workspace: WorkspaceView }
  | { kind: 'archived'; workspace: WorkspaceView }
  | { kind: 'ambiguous'; choices: readonly WorkspaceView[] }
  | { kind: 'none' };

const TIERS: readonly AutocompleteTier[] = ['exact', 'prefix', 'fuzzy'];

/**
 * The business a spoken name means (F4.1 Behavior 5): the matches of the best tier only, so an exact name or alias wins
 * over a business that merely starts with it ("المطعم" over "مطعم التجمع", F4.1 "Edge cases"). One match of that tier
 * is the answer, archived or not, and so is the one whose whole name it is among several that only start so;
 * several are choices. A prefix or a near match of a name shorter than
 * `SWITCH_GUESS_MIN_LETTERS` is only a choice to ask about, and an article alone matches nothing.
 */
export function matchWorkspace(workspaces: readonly WorkspaceView[], name: string): WorkspaceMatch {
  const letters = queryLetters(name);
  if (letters === 0) return { kind: 'none' };
  const byId = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
  const entities = workspaces.map((workspace): AutocompleteEntity => ({
    kind: 'workspace',
    id: workspace.id,
    name: workspace.name,
    otherNames: [
      ...(workspace.nameAlt === null ? [] : [workspace.nameAlt]),
      ...workspace.otherNames,
    ],
    workspaceIds: [],
    recentAt: null,
  }));
  const found = suggest(buildAutocompleteIndex(entities), {
    kind: 'workspace',
    query: name,
    workspaceId: null,
    limit: workspaces.length,
  });
  const best = TIERS.find((tier) => found.some((match) => match.tier === tier));
  const inTier = found.filter((match) => match.tier === best);
  // A name that is the whole of one business, not only the start of others, is that business: «المطعم» and
  // "mat3am" mean المطعم, not «مطعم التجمع».
  const whole = inTier.filter((match) => match.whole);
  const choices = (whole.length === 1 ? whole : inTier)
    .map((match) => byId.get(match.entity.id))
    .filter((workspace): workspace is WorkspaceView => workspace !== undefined);
  const [only, ...more] = choices;
  if (only === undefined) return { kind: 'none' };
  const sure = best === 'exact' || letters >= SWITCH_GUESS_MIN_LETTERS;
  if (more.length === 0 && sure) {
    return { kind: only.archived ? 'archived' : 'found', workspace: only };
  }
  return { kind: 'ambiguous', choices: choices.slice(0, SWITCH_CHOICES_MAX) };
}

export const listWorkspacesTool = defineTool(listWorkspacesSchema, {
  // How the owner finds the way out of a deleted workspace.
  runsWithoutWorkspace: true,
  query: async (context, { include_archived }) => ({
    workspaces: (await readWorkspaces(context)).filter(
      (workspace) => include_archived || !workspace.archived,
    ),
    activeId: context.workspaceId,
  }),
  project: ({ workspaces, activeId }, { include_archived }) => ({
    workspaces: workspaces.map((workspace) => ({
      h: entityRef('workspace', workspace.id),
      name: workspace.name,
      name_alt: workspace.nameAlt,
      kind: workspace.kind,
      other_names: workspace.otherNames.slice(0, OTHER_NAMES_SHOWN),
      ...(include_archived ? { archived: workspace.archived } : {}),
    })),
    active: activeId === null ? null : entityRef('workspace', activeId),
  }),
});

/** What the switch found: a scope to show, or what to ask the owner. */
export type SwitchResult =
  | { kind: 'portfolio' }
  | WorkspaceMatch
  /** A handle of a business that is gone since it was given. */
  | { kind: 'gone' };

const choiceOf = (workspace: WorkspaceView) => ({
  h: entityRef('workspace', workspace.id),
  name: workspace.name,
  name_alt: workspace.nameAlt,
  ...(workspace.archived ? { archived: true } : {}),
});

/** The same, with real ids, for the chips of the screens (F3.2 Behavior 3a "UI"). */
const chipOf = (workspace: WorkspaceView): WorkspaceChip => ({
  workspace_id: workspace.id,
  name: workspace.name,
  name_alt: workspace.nameAlt,
  kind: workspace.kind,
  color: workspace.color,
  icon: workspace.icon,
  archived: workspace.archived,
});

export const switchWorkspaceTool = defineTool(switchWorkspaceSchema, {
  runsWithoutWorkspace: true,
  query: async (context, { name, workspace_id, portfolio }): Promise<SwitchResult> => {
    if (portfolio) return { kind: 'portfolio' };
    if (workspace_id !== null) {
      const row = await context.get('workspaces', workspace_id);
      if (!row || row['deleted_at'] !== null) return { kind: 'gone' };
      const workspace = viewOf(row);
      return { kind: workspace.archived ? 'archived' : 'found', workspace };
    }
    return matchWorkspace(await readWorkspaces(context), name ?? '');
  },
  project: (result): Json => {
    switch (result.kind) {
      case 'portfolio':
        return {
          status: 'switched',
          scope: 'portfolio',
          client_action: { type: 'set_scope', scope: { kind: 'portfolio' } },
        };
      case 'found': {
        const workspace = entityRef('workspace', result.workspace.id);
        return {
          status: 'switched',
          scope: { workspace, name: result.workspace.name },
          client_action: { type: 'set_scope', scope: { kind: 'workspace', id: workspace } },
        };
      }
      case 'archived':
        return {
          status: 'archived',
          workspace: choiceOf(result.workspace),
          offer: 'unarchive',
          hint:
            'Nothing was switched: this business is archived. Offer to bring it back; only if the owner agrees, ' +
            'call workspaces.unarchive, then workspaces.switch with its handle.',
        };
      case 'ambiguous':
        return {
          status: 'ambiguous',
          choices: result.choices.map(choiceOf),
          hint:
            'Nothing was switched. Ask the owner which one they mean (the app shows the choices as chips), then ' +
            'call workspaces.switch with the handle they chose.',
        };
      case 'none':
      case 'gone':
        return {
          status: 'not_found',
          hint: 'Nothing was switched. Call workspaces.list and ask the owner which business they mean.',
        };
    }
  },
  clientAction: (result): ClientAction | null => {
    if (result.kind === 'portfolio') return { type: 'set_scope', scope: { kind: 'portfolio' } };
    if (result.kind === 'found') {
      return { type: 'set_scope', scope: { kind: 'workspace', id: result.workspace.id } };
    }
    return null;
  },
  // The shape is `workspaceSwitchUiSchema` of core, which the chips of `@dawwen/ui` read.
  ui: (result): WorkspaceSwitchUi | null => {
    switch (result.kind) {
      case 'found':
        return { kind: 'switched', workspace: chipOf(result.workspace) };
      case 'archived':
        return { kind: 'unarchive_offer', workspace: chipOf(result.workspace) };
      case 'ambiguous':
        return { kind: 'choices', choices: result.choices.map(chipOf) };
      case 'portfolio':
      case 'none':
      case 'gone':
        return null;
    }
  },
});

export const unarchiveWorkspaceTool = defineTool(unarchiveWorkspaceSchema, {
  command: unarchiveWorkspace,
  args: ({ workspace_id }) => [{ id: workspace_id }],
  project: (_result, { workspace_id }) => ({ unarchived: entityRef('workspace', workspace_id) }),
});

export const WORKSPACE_TOOLS = [
  listWorkspacesTool,
  switchWorkspaceTool,
  unarchiveWorkspaceTool,
] as const;
