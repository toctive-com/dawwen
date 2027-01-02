// SPDX-License-Identifier: AGPL-3.0-only
// The facts about a person as the device holds them (E4 F4.4 Behavior 5, E3 F3.6, T4.4-15): the projection of
// `memory_facts` (02 §2.13) has the user's normal facts that are suggested or accepted. Suggestions pass the one filter
// of core (`suggestableFacts`, D-052) before the page shows them, so a health, religion or political fact is never
// offered, whatever wrote it. Sensitive facts never reach the device: the page asks the server for them (fact-writer.ts).
import { suggestableFacts } from '@dawwen/core';

/** The facts of the projection. `useQuery` reads one table; the person is chosen in `factGroups`. */
export const PERSON_FACTS_QUERY =
  'SELECT id, subject_type, subject_id, fact, status, created_at FROM memory_facts ' +
  "WHERE subject_type = 'person' AND subject_id = ?";

export interface FactRow {
  id: string;
  subject_type: string;
  subject_id: string;
  fact: string;
  status: string;
  created_at: string | null;
}

/** A sensitive fact of a person, as the server gives it to the page only (D-090). */
export interface SensitiveFact {
  id: string;
  fact: string;
  /** The "AI may use this" opt-in (D-102), set by T4.4-16; off by default. */
  ai_use_allowed: boolean;
}

export interface FactGroups {
  /** Suggestions that may be shown, newest first: the owner decides the latest first. */
  suggested: FactRow[];
  /** Accepted facts, oldest first, as they were learned. */
  accepted: FactRow[];
}

const byCreated = (a: FactRow, b: FactRow) =>
  (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id);

/** The facts of one person, in the two groups of the Facts section. */
export function factGroups(rows: readonly FactRow[], personId: string): FactGroups {
  const own = rows.filter((row) => row.subject_type === 'person' && row.subject_id === personId);
  return {
    suggested: suggestableFacts(own.filter((row) => row.status === 'suggested'))
      .sort(byCreated)
      .reverse(),
    accepted: own.filter((row) => row.status === 'accepted').sort(byCreated),
  };
}
