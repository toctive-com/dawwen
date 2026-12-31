// SPDX-License-Identifier: AGPL-3.0-only
// The owner's confirmation of a learned alias (E2 F2.6 Behavior 5, 02 §2.6 provenance gate, T2.6-02). An alias that the
// pipeline learned from someone else's text waits, unused by keyterms, context packs and routing, until the owner
// confirms it in the vocabulary editor (T2.6-08) or on the F2.6 alias card. Only the server writes `entity_aliases`, so
// the command is online-only, like `people.addAlias`.
import { z } from 'zod';
import { type AnyCommand, defineCommand, type Inverse } from './commands/define.js';
import { CommandError } from './commands/errors.js';
import type { Json } from './commands/repo.js';
import { idSchema } from './ids.js';

const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

/**
 * Confirms an alias (`entity_aliases.confirmed_at`), so that an `external` one is used from now on. An alias that needs
 * no confirmation (the owner's, or one confirmed already) is no change. With `confirmed: false`: the undo, which makes
 * an alias that this command confirmed wait again.
 */
export const confirmAlias = defineCommand({
  name: 'alias.confirm',
  v: 1,
  clientCallable: false,
  args: z.strictObject({ alias_id: idSchema, confirmed: z.literal(false).optional() }),
  touches: { entity_aliases: ['confirmed_at'] },
  run: async (context, { alias_id, confirmed = true }) => {
    const alias = await context.lock('entity_aliases', alias_id);
    if (!alias) throw new CommandError('E_NOT_FOUND', ['alias_id']);
    if (!confirmed) {
      if (alias['confirmed_at'] !== null) {
        await context.update('entity_aliases', alias_id, { confirmed_at: null });
      }
      return;
    }
    if (alias['provenance'] !== 'external' || alias['confirmed_at'] !== null) return;
    await context.update('entity_aliases', alias_id, { confirmed_at: context.now });
  },
  // The undo of a confirmation makes the alias wait again; the undo of that (the redo) confirms it again.
  invert: ({ entity_id, before }): Inverse =>
    inverse(
      confirmAlias,
      before?.['confirmed_at'] === null
        ? { alias_id: entity_id, confirmed: false }
        : { alias_id: entity_id },
    ),
});

export const ALIAS_COMMANDS = [confirmAlias] as const;
