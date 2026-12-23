// SPDX-License-Identifier: AGPL-3.0-only
// Notification channels: push, web push, desktop, email and WhatsApp.
export { type Email, type EmailContent, renderEmail } from './email.js';
export {
  createConsoleMailer,
  createMemoryMailer,
  createResendMailer,
  type Mail,
  MailError,
  type Mailer,
  type MemoryMailer,
  type ResendOptions,
} from './mailer.js';
export { createWriter, loadRecipient, type Recipient, type Writer } from './recipient.js';
