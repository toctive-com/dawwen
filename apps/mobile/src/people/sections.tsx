// SPDX-License-Identifier: AGPL-3.0-only
// The sections of the person page (E4 F4.4 Behavior 5) and the slots other features fill: meetings (F8.4), facts
// (T4.4-15) and the timeline (T3.6-05) register a section here when they ship, at an order between these, so the page
// never shows a section that does not work yet.
import type { MessageKey } from '@dawwen/i18n';
import { ListItem, SPACING, StatusIcon, Text } from '@dawwen/ui';
import type { ComponentType, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import {
  type ItemRow,
  type ItemSectionId,
  type PersonRow,
  type sectionItems,
  statusOf,
} from './directory';

/** What every section gets: the person, their items by section, and the names of the businesses. */
export interface PersonSectionProps {
  person: PersonRow;
  items: ReturnType<typeof sectionItems>;
  workspaceNames: ReadonlyMap<string, string>;
}

export interface PersonSection {
  /** Stable: tests and the `testID` of the section use it. */
  id: string;
  /** Top to bottom. The built-in ones are 10 apart. */
  order: number;
  Component: ComponentType<PersonSectionProps>;
}

const SECTIONS = new Map<string, PersonSection>();

export function registerPersonSection(section: PersonSection): void {
  if (SECTIONS.has(section.id)) throw new Error(`Person section ${section.id} registered twice`);
  SECTIONS.set(section.id, section);
}

/** The registered sections in their order. */
export const personSections = (): PersonSection[] =>
  [...SECTIONS.values()].sort((a, b) => a.order - b.order);

/** A section with a heading that screen readers can jump to, and what it holds or that it is empty. */
export function SectionFrame({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <View style={styles.section} testID={`section-${id}`}>
      <View style={styles.heading}>
        <Text variant="heading" isHeading>
          {title}
        </Text>
        {count !== undefined && count > 0 && (
          <Text variant="label" color="muted">
            {t('people.section_count', { count })}
          </Text>
        )}
      </View>
      {children ?? (
        <Text color="muted" testID={`section-${id}-empty`}>
          {t('people.section_empty')}
        </Text>
      )}
    </View>
  );
}

const STATUS_LABELS = {
  inbox: 'items.status_inbox',
  todo: 'items.status_todo',
  in_progress: 'items.status_in_progress',
  waiting: 'items.status_waiting',
  done: 'items.status_done',
  cancelled: 'items.status_cancelled',
  someday: 'items.status_someday',
} as const satisfies Record<string, MessageKey>;

function ItemList({
  items,
  workspaceNames,
  testID,
}: {
  items: readonly ItemRow[];
  workspaceNames: ReadonlyMap<string, string>;
  testID: string;
}) {
  const { t } = useI18n();
  return (
    <View role="list" testID={testID}>
      {items.map((item) => {
        const status = statusOf(item);
        const parts = [
          workspaceNames.get(item.workspace_id),
          status && t(STATUS_LABELS[status]),
        ].filter((part): part is string => !!part);
        return (
          <View key={item.id} role="listitem">
            <ListItem
              title={item.title}
              {...(parts.length > 0 && { subtitle: parts.join(' · ') })}
              {...(status && { leading: <StatusIcon status={status} label={null} /> })}
              testID={`item-${item.id}`}
            />
          </View>
        );
      })}
    </View>
  );
}

function itemSection(id: ItemSectionId, order: number, title: MessageKey): PersonSection {
  function Section({ items, workspaceNames }: PersonSectionProps) {
    const { t } = useI18n();
    const shown = items[id];
    return (
      <SectionFrame id={id} title={t(title)} count={shown.length}>
        {shown.length > 0 ? (
          <ItemList items={shown} workspaceNames={workspaceNames} testID={`section-${id}-items`} />
        ) : null}
      </SectionFrame>
    );
  }
  Section.displayName = `PersonSection(${id})`;
  return { id, order, Component: Section };
}

function NotesSection({ person }: PersonSectionProps) {
  const { t } = useI18n();
  const notes = person.notes?.trim();
  return (
    <SectionFrame id="notes" title={t('people.section_notes')}>
      {/* Markdown as the user wrote it, until the editor of T4.4-06 renders it. */}
      {notes ? <Text isContent>{notes}</Text> : null}
    </SectionFrame>
  );
}

// F4.4 Behavior 5, in its order. Meetings (F8.4) come at 50, facts (T4.4-15) at 70.
registerPersonSection(itemSection('waiting', 10, 'people.section_waiting'));
registerPersonSection(itemSection('owed', 20, 'people.section_owed'));
registerPersonSection(itemSection('assigned', 30, 'people.section_assigned'));
registerPersonSection(itemSection('mentioned', 40, 'people.section_mentioned'));
registerPersonSection({ id: 'notes', order: 60, Component: NotesSection });

const styles = StyleSheet.create({
  section: { gap: SPACING.sm },
  heading: { flexDirection: 'row', alignItems: 'baseline', gap: SPACING.sm },
});
