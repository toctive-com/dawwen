// SPDX-License-Identifier: AGPL-3.0-only
// Alerts to the owner about the account itself (F0.4): content-free, in the reader's language, never suppressible.
import { schema, type Transaction } from '@dawwen/db';
import {
  createWriter,
  loadRecipient,
  type Mail,
  type Mailer,
  renderEmail,
  type Writer,
} from '@dawwen/notify';
import type { Logger } from '@dawwen/observability';
import { eq } from 'drizzle-orm';

export type AlertKind = 'refresh_reuse';

const CONTENT: Record<AlertKind, (writer: Writer) => { subject: string; paragraphs: string[] }> = {
  refresh_reuse: ({ t }) => ({
    subject: t('auth.reuse_subject'),
    paragraphs: [t('auth.reuse_body')],
  }),
};

/**
 * Writes an alert inside the transaction that decided it, and sends it after the commit: a rolled-back decision sends
 * nothing. Push alerts join when the push channel exists (F4.3); until then the owner gets the email.
 */
export class OwnerAlerts {
  constructor(
    private readonly mailer: Mailer,
    private readonly log?: Logger,
  ) {}

  /** Undefined when the user is gone. */
  async prepare(tx: Transaction, userId: string, kind: AlertKind): Promise<Mail | undefined> {
    const [user] = await tx
      .select({ email: schema.users.email })
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    const recipient = await loadRecipient(tx, { userId });
    if (!user || !recipient) return undefined;
    const writer = createWriter(recipient);
    return { to: user.email, ...renderEmail(writer, CONTENT[kind](writer)) };
  }

  /** An alert that cannot be sent must not fail the request that raised it. */
  async send(mail: Mail | undefined): Promise<void> {
    if (!mail) return;
    try {
      await this.mailer.send(mail);
    } catch (error) {
      this.log?.error('Owner alert not sent', { error });
    }
  }
}
