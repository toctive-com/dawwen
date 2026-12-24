// SPDX-License-Identifier: AGPL-3.0-only
// mime.parse: a raw mail → `message.json` (plain text, addresses, subject) and its attachments as opaque files
// (02-architecture §8.1.2 item 5). At most 25 MB, 50 parts, 10 levels of nesting and 256 KB of headers. Nothing in a
// mail is fetched, executed or rendered; HTML becomes text here.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type MimeRequest, type ParsedMail, SANDBOX_CAPS, type SandboxOutput } from '@dawwen/core';
import PostalMime, { type Address } from 'postal-mime';
import { htmlToText, tidy } from './html-text.js';
import { type Done, type JobPaths, Rejection } from './outcome.js';

export const MAIL_OUTPUT = 'message.json';

const PARSER_ERRORS: Record<string, Rejection['reason']> = {
  EMAXNESTINGDEPTH: 'too_deep',
  EMAXPARTCOUNT: 'too_many_parts',
  EMAXHEADERSIZE: 'headers_too_large',
  EMAXFORWARDEDADDRESSES: 'headers_too_large',
};

/** A value from a header, for display only: one line, no control characters, bounded. */
export function headerText(value: string | undefined | null, max: number): string | null {
  if (value === undefined || value === null) return null;
  const text = tidy(value.replace(/[\r\n]+/g, ' ')).slice(0, max);
  return text === '' ? null : text;
}

const mailbox = (address: Address): string[] =>
  address.group
    ? address.group.flatMap(mailbox)
    : [address.name ? `${address.name} <${address.address}>` : address.address];

/** A declared type is kept only when it looks like one; it is never trusted to serve the file (§8.1.2 item 6). */
export function declaredType(value: string): string {
  const type = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/.test(type)
    ? type
    : 'application/octet-stream';
}

/** A file name from a mail, for display only: no directories, no control characters. */
export function displayName(value: string | null): string | null {
  if (value === null) return null;
  const name = headerText(value.replace(/[/\\]/g, '_'), 255);
  return name === null || /^\.+$/.test(name) ? null : name;
}

export async function parseMail(request: MimeRequest, paths: JobPaths): Promise<Done> {
  const { limits } = request;
  const raw = await readFile(paths.input);
  let email: Awaited<ReturnType<typeof PostalMime.parse>>;
  try {
    email = await PostalMime.parse(raw, {
      maxNestingDepth: limits.nesting,
      maxPartCount: limits.parts,
      maxHeadersSize: limits.header_bytes,
      maxRfc822NestingDepth: Math.min(limits.nesting, SANDBOX_CAPS.mime.nesting),
      maxForwardedAddresses: 1000,
      attachmentEncoding: 'arraybuffer',
    });
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    throw new Rejection((typeof code === 'string' && PARSER_ERRORS[code]) || 'decode_failed');
  }

  const textCap = SANDBOX_CAPS.mime.textBytes;
  const text = email.text
    ? tidy(email.text.slice(0, textCap * 2)).slice(0, textCap)
    : email.html
      ? htmlToText(email.html, textCap)
      : '';
  const attachments = email.attachments.slice(0, limits.parts);
  let total = 0;
  const outputs: SandboxOutput[] = [];
  const listed: ParsedMail['attachments'] = [];
  for (const [index, attachment] of attachments.entries()) {
    const file = `attachment-${index + 1}`;
    const content =
      typeof attachment.content === 'string'
        ? Buffer.from(attachment.content)
        : new Uint8Array(attachment.content);
    total += content.byteLength;
    if (total > limits.output_bytes) throw new Rejection('output_too_large');
    await writeFile(join(paths.outDir, file), content, { flag: 'wx', mode: 0o600 });
    outputs.push({ name: file, type: 'application/octet-stream', bytes: content.byteLength });
    listed.push({
      file,
      filename: displayName(attachment.filename),
      declared_type: declaredType(attachment.mimeType),
      bytes: content.byteLength,
    });
  }

  const message: ParsedMail = {
    subject: headerText(email.subject, 2000),
    from: email.from ? (headerText(mailbox(email.from)[0], 1000) ?? null) : null,
    to: (email.to ?? [])
      .flatMap(mailbox)
      .slice(0, 200)
      .flatMap((address) => headerText(address, 1000) ?? []),
    date: headerText(email.date, 100),
    message_id: headerText(email.messageId, 1000),
    text,
    attachments: listed,
  };
  const json = Buffer.from(JSON.stringify(message));
  total += json.byteLength;
  if (total > limits.output_bytes) throw new Rejection('output_too_large');
  await writeFile(join(paths.outDir, MAIL_OUTPUT), json, { flag: 'wx', mode: 0o600 });
  outputs.unshift({ name: MAIL_OUTPUT, type: 'application/json', bytes: json.byteLength });
  return { outputs, meta: { attachments: listed.length } };
}
