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

export type AlertKind =
  'refresh_reuse' | 'code_locked' | 'request_burst' | 'other_device' | 'step_up_change';

const CONTENT: Record<AlertKind, (writer: Writer) => { subject: string; paragraphs: string[] }> = {
  refresh_reuse: ({ t }) => ({
    subject: t('auth.reuse_subject'),
    paragraphs: [t('auth.reuse_body')],
  }),
  code_locked: ({ t }) => ({
    subject: t('auth.locked_subject'),
    paragraphs: [t('auth.locked_body')],
  }),
  request_burst: ({ t }) => ({
    subject: t('auth.burst_subject'),
    paragraphs: [t('auth.burst_body')],
  }),
  other_device: ({ t }) => ({
    subject: t('auth.other_device_subject'),
    paragraphs: [t('auth.other_device_body')],
  }),
  step_up_change: ({ t }) => ({
    subject: t('auth.change_subject'),
    paragraphs: [t('auth.change_body')],
  }),
};

/** The email of a magic link and its code. */
export function signInMail(writer: Writer, to: string, code: string, url: string): Mail {
  const { t } = writer;
  return {
    to,
    ...renderEmail(writer, {
      subject: t('auth.link_subject'),
      paragraphs: [t('auth.link_code', { code }), t('auth.link_how'), t('auth.link_ignore')],
      action: { label: t('auth.link_action'), url },
    }),
  };
}

/** How to write to a user, read when the mail is made. */
export async function writerFor(
  tx: Transaction,
  userId: string,
): Promise<{ email: string; writer: Writer } | undefined> {
  const [user] = await tx
    .select({ email: schema.users.email })
    .from(schema.users)
    .where(eq(schema.users.id, userId));
  const recipient = await loadRecipient(tx, { userId });
  return user && recipient && { email: user.email, writer: createWriter(recipient) };
}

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
    const reader = await writerFor(tx, userId);
    return (
      reader && { to: reader.email, ...renderEmail(reader.writer, CONTENT[kind](reader.writer)) }
    );
  }

  /** A mail that cannot be sent must not fail the request that raised it, nor tell the client anything. */
  async send(...mails: (Mail | undefined)[]): Promise<void> {
    for (const mail of mails) {
      if (!mail) continue;
      try {
        await this.mailer.send(mail);
      } catch (error) {
        this.log?.error('Sign-in mail not sent', { error });
      }
    }
  }
}
