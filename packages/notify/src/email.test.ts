// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { createWriter, type Recipient, renderEmail } from './index.js';

const reader: Recipient = {
  locale: 'ar',
  numerals: 'latn',
  gender: null,
  timeZone: 'Africa/Cairo',
};
const content = {
  subject: 'تصدير\r\nBcc: x@example.com',
  paragraphs: ['<b>حسن</b> & "منى"', 'one\ntwo'],
  action: { label: 'تنزيل', url: 'https://example.com/?a=1&b=2' },
};

test('an Arabic email reads from right to left, and shows typed text as it is', () => {
  const { subject, html, text } = renderEmail(createWriter(reader), content);
  expect(subject).toBe('تصدير Bcc: x@example.com');
  expect(html).toContain('<html lang="ar" dir="rtl">');
  expect(html).toContain('<div lang="ar" dir="rtl"');
  expect(html).toContain('<p>&lt;b&gt;حسن&lt;/b&gt; &amp; &quot;منى&quot;</p>');
  expect(html).toContain('one<br>two');
  expect(html).toContain('href="https://example.com/?a=1&amp;b=2"');
  expect(text).toBe(
    '<b>حسن</b> & "منى"\n\none\ntwo\n\nتنزيل:\nhttps://example.com/?a=1&b=2\n\nدوّن\n',
  );
});

test('an English email reads from left to right, also without a link', () => {
  const writer = createWriter({ ...reader, locale: 'en' });
  const { html, text } = renderEmail(writer, { subject: 'Hi', paragraphs: ['Ready.'] });
  expect(html).toContain('<html lang="en" dir="ltr">');
  expect(html).not.toContain('<a ');
  expect(text).toBe('Ready.\n\nDawwen\n');
});

test.each(['javascript:alert(1)', 'data:text/html,x', 'example.com'])(
  'refuses the link %s',
  (url) => {
    expect(() =>
      renderEmail(createWriter(reader), { ...content, action: { label: 'x', url } }),
    ).toThrow(TypeError);
  },
);

test('cleans the link', () => {
  const action = { label: 'x', url: ' https://example.com/a\nb ' };
  expect(renderEmail(createWriter(reader), { ...content, action }).text).toContain(
    'x:\nhttps://example.com/ab\n',
  );
});

test('reports a message that is missing', () => {
  const problems: string[] = [];
  const writer = createWriter(reader, (key) => problems.push(key));
  writer.t('app.nothing' as 'app.name');
  expect(problems).toContain('app.nothing');
});
