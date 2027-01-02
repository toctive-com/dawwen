// SPDX-License-Identifier: AGPL-3.0-only
// Who decides, changes and adds the facts about a person (E4 F4.4 Behavior 5, T4.4-15). Only the server writes
// `memory_facts`, so every change is an online command: `memory.accept`, `memory.reject`, `memory.edit` and
// `memory.forget` and `memory.unmarkSensitive` of core, and `memory.addSensitive` (02 §2.6, T3.6-03) for a sensitive fact the owner typed and
// confirmed. Sensitive facts are not in the device's projection either, so the page reads them from the server. All of it
// reaches a screen through the online command route `POST /v1/commands` of 02 §4.1, which no task has built yet: until
// it exists there is no writer, and the Facts section shows the synced facts without its controls, like the names
// screen (alias-writer.ts).
import type { SensitiveFact } from './facts';

/** The server side of the Facts section. Every method throws when the server refuses or cannot be reached. */
export interface FactWriter {
  /** `memory.accept {id}`: «احفظ» on a suggestion. */
  accept: (id: string) => Promise<void>;
  /** `memory.reject {id}`: «لأ» on a suggestion. */
  dismiss: (id: string) => Promise<void>;
  /**
   * `memory.edit {id, fact}`. A normal fact whose new text the server's check finds sensitive (health, religion or
   * politics, by the lexicon or the `facts.sensitivity` model, failing closed: F3.6 Behavior 4a) becomes a sensitive
   * fact with a new id, and leaves the synced facts.
   */
  edit: (id: string, fact: string) => Promise<void>;
  /** `memory.unmarkSensitive {id}`: the owner's "not sensitive" on a sensitive fact. */
  unmark: (id: string) => Promise<void>;
  /** `memory.forget {id}`. */
  forget: (id: string) => Promise<void>;
  /** `memory.addSensitive {person_id, fact}`, called only after the owner's confirm tap (D-090). */
  addSensitive: (personId: string, fact: string) => Promise<void>;
  /** The person's sensitive facts, which never sync to devices. */
  sensitiveFacts: (personId: string) => Promise<SensitiveFact[]>;
}

/** The writer of this app, or `undefined` while the online route is missing. */
export function useFactWriter(): FactWriter | undefined {
  return undefined;
}
