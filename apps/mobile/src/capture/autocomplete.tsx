// SPDX-License-Identifier: AGPL-3.0-only
// Autocomplete of the quick-capture sheet (E1 F1.3 "Autocomplete", T1.3-03): what the device holds of people, tags,
// workspaces and their aliases, indexed once per change, and the list under the text area that completes the `#tag` or
// `@person` at the caret. The matching is `@dawwen/core` (`suggest`); everything here reads the local database, so it
// works offline. The workspace pill searches the same index with `kind: 'workspace'`.
import {
  activeTokenAt,
  type AutocompleteIndex,
  type AutocompleteKind,
  type AutocompleteRows,
  type AutocompleteSuggestion,
  autocompleteEntities,
  buildAutocompleteIndex,
  completeToken,
  suggest,
} from '@dawwen/core';
import { ListItem } from '@dawwen/ui';
import { useQuery } from '@dawwen/sync/client';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useI18n } from '../i18n';

/** Live people: a deleted one is never suggested (the core leaves it out again, should a row slip through). */
export const AUTOCOMPLETE_PEOPLE_QUERY =
  'SELECT id, display_name, name_alt, last_interaction_at, deleted_at FROM people WHERE deleted_at IS NULL';
export const AUTOCOMPLETE_PERSON_WORKSPACES_QUERY =
  'SELECT person_id, workspace_id, deleted_at FROM person_workspaces WHERE deleted_at IS NULL';
export const AUTOCOMPLETE_TAGS_QUERY =
  'SELECT id, workspace_id, name, updated_at, deleted_at FROM tags WHERE deleted_at IS NULL';
/** Archived ones too: the core needs them to tell a link to an archived workspace from one to a deleted workspace. */
export const AUTOCOMPLETE_WORKSPACES_QUERY =
  'SELECT id, name, name_alt, archived_at, deleted_at FROM workspaces WHERE deleted_at IS NULL';
// TODO(T2.6-02): once the alias provenance gate lands (PR #229), read only trusted aliases (`isTrustedAlias`, or filter
// `provenance`/`confirmed_at`): Save links an `@handle` to the person of an alias read here.
export const AUTOCOMPLETE_ALIASES_QUERY =
  'SELECT entity_type, entity_id, alias, expires_at FROM entity_aliases ' +
  "WHERE entity_type IN ('person', 'workspace')";

type Rows<K extends keyof AutocompleteRows> = AutocompleteRows[K] extends readonly (infer R)[]
  ? R
  : never;

/** The index of what the device holds, built again when any of its rows change. */
export function useAutocompleteIndex(): AutocompleteIndex {
  const people = useQuery<Rows<'people'>>(AUTOCOMPLETE_PEOPLE_QUERY).data;
  const personWorkspaces = useQuery<Rows<'personWorkspaces'>>(
    AUTOCOMPLETE_PERSON_WORKSPACES_QUERY,
  ).data;
  const tags = useQuery<Rows<'tags'>>(AUTOCOMPLETE_TAGS_QUERY).data;
  const workspaces = useQuery<Rows<'workspaces'>>(AUTOCOMPLETE_WORKSPACES_QUERY).data;
  const aliases = useQuery<Rows<'aliases'>>(AUTOCOMPLETE_ALIASES_QUERY).data;
  // An alias that expires while the sheet is open may still be offered: it stops at the next change of the rows.
  const [now] = useState(() => Date.now());
  return useMemo(
    () =>
      buildAutocompleteIndex(
        autocompleteEntities({ people, personWorkspaces, tags, workspaces, aliases, now }),
      ),
    [people, personWorkspaces, tags, workspaces, aliases, now],
  );
}

/** What was picked: an entity, or `id: null` for a name that none has yet (created or proposed on save). */
export interface TokenPick {
  kind: Exclude<AutocompleteKind, 'workspace'>;
  id: string | null;
  name: string;
}

export interface TokenSuggestionsProps {
  text: string;
  /** The caret in `text` (UTF-16 offset), from the text area's selection. */
  caret: number;
  /** The workspace of the capture: the pill. `null`: the portfolio. */
  workspaceId: string | null;
  /** The text with the pick in it, where typing goes on, and what was picked. */
  onComplete: (next: { text: string; caret: number }, pick: TokenPick) => void;
  limit?: number;
  /** `useAutocompleteIndex()` of the sheet, which Save reads too: one index per change of the rows. */
  index: AutocompleteIndex;
}

/**
 * The suggestions for the token at the caret: nothing when the caret is not in a `#tag` or `@person`. When nothing
 * matches the typed name exactly, the last row keeps it as typed: «شخص جديد؟» for a person (the pipeline proposes it,
 * F1.3 "Edge cases"; nothing is created here) or a new tag (made on save, F4.2 Behavior 5).
 */
export function TokenSuggestions({
  text,
  caret,
  workspaceId,
  onComplete,
  limit,
  index,
}: TokenSuggestionsProps) {
  const token = activeTokenAt(text, caret);
  // The React Compiler memoizes this per token and index; one call takes a few milliseconds at most.
  const suggestions: AutocompleteSuggestion[] = token
    ? suggest(index, {
        kind: token.kind,
        query: token.query,
        workspaceId,
        ...(limit !== undefined && { limit }),
      })
    : [];
  const { t } = useI18n();
  if (!token) return null;
  const pick = (name: string, id: string | null) =>
    onComplete(completeToken(text, token, name), { kind: token.kind, id, name });
  const isNew = token.query !== '' && suggestions[0]?.tier !== 'exact';
  if (suggestions.length === 0 && !isNew) return null;
  return (
    <View role="list" aria-label={t('capture.suggestions')} testID="token-suggestions">
      {suggestions.map(({ entity, matched }) => (
        <View key={entity.id} role="listitem">
          <ListItem
            title={entity.name}
            {...(matched !== entity.name && {
              subtitle: t('capture.suggestion_also', { name: matched }),
            })}
            onPress={() => pick(entity.name, entity.id)}
            testID={`suggestion-${entity.id}`}
          />
        </View>
      ))}
      {isNew && (
        <View role="listitem">
          <ListItem
            title={t(
              token.kind === 'person'
                ? 'capture.suggestion_new_person'
                : 'capture.suggestion_new_tag',
              { name: token.query },
            )}
            onPress={() => pick(token.query, null)}
            testID="suggestion-new"
          />
        </View>
      )}
    </View>
  );
}
