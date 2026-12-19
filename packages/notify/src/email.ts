// SPDX-License-Identifier: AGPL-3.0-only
import type { Writer } from './recipient.js';

export interface EmailContent {
  subject: string;
  /** Plain text. */
  paragraphs: string[];
  action?: { label: string; url: string };
}

export interface Email {
  subject: string;
  text: string;
  html: string;
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const escape = (text: string) => text.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? '');

/** The one layout of all emails. Mail apps drop style sheets and the `html` element, so both are repeated inside. */
export function renderEmail(
  { locale, direction, t }: Pick<Writer, 'locale' | 'direction' | 't'>,
  { subject, paragraphs, action }: EmailContent,
): Email {
  // Written as it was parsed, so the checked address is the one in the email.
  const url = action && new URL(action.url);
  if (url && !/^https?:$/.test(url.protocol)) {
    throw new TypeError('The link of an email must be a web address');
  }
  const line = subject.replace(/\s+/g, ' ').trim();
  const name = t('app.name');
  const side = direction === 'rtl' ? 'right' : 'left';
  const html = [
    '<!doctype html>',
    `<html lang="${locale}" dir="${direction}">`,
    `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(line)}</title></head>`,
    '<body style="margin:0">',
    `<div lang="${locale}" dir="${direction}" style="max-width:560px;margin:0 auto;padding:24px;text-align:${side};font:16px/1.7 system-ui,'Segoe UI',Tahoma,Arial,sans-serif">`,
    `<p style="font-weight:700">${escape(name)}</p>`,
    ...paragraphs.map((text) => `<p>${escape(text).replaceAll('\n', '<br>')}</p>`),
    ...(action && url
      ? [
          `<p><a href="${escape(url.href)}" style="display:inline-block;padding:10px 20px;border-radius:8px;background:#1d4ed8;color:#ffffff;text-decoration:none">${escape(action.label)}</a></p>`,
          // For a mail app that does not open links.
          `<p dir="ltr" style="font-size:13px;word-break:break-all">${escape(url.href)}</p>`,
        ]
      : []),
    '</div></body></html>',
  ].join('\n');
  const text = [...paragraphs, ...(action && url ? [`${action.label}:\n${url.href}`] : []), name];
  return { subject: line, text: `${text.join('\n\n')}\n`, html };
}
