// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { htmlToText, tidy } from './html-text.js';

test('keeps the text and the line breaks, and nothing of the markup', () => {
  const html = `<html><head><title>T</title><style>p { color: red }</style></head>
    <body><p>Hello <b>there</b>,</p><div>second&nbsp;line &amp; more</div>
    <ul><li>one</li><li>two</li></ul><table><tr><td>a</td><td>b</td></tr></table></body></html>`;
  expect(htmlToText(html)).toBe('Hello there,\nsecond line & more\n- one\n- two\na b');
});

test('drops scripts, comments, styles and embedded documents with their content', () => {
  const html =
    '<p>before</p><script>fetch("http://example.invalid/x")</script><!-- hidden --><svg><text>no</text></svg>' +
    '<iframe src="http://example.invalid">frame</iframe><SCRIPT type="x">alert(1)</SCRIPT ><p>after</p>';
  expect(htmlToText(html)).toBe('before\nafter');
});

test('decodes entities, but never into markup or control characters', () => {
  expect(
    htmlToText('&lt;script&gt; &#65;&#x42; &quot;q&quot; &unknown; &#0; &#x1b;[31m &#xD800;'),
  ).toBe('<script> AB "q" &unknown; [31m');
});

test('an unfinished tag or comment ends the text', () => {
  expect(htmlToText('text <b')).toBe('text');
  expect(htmlToText('text <!-- open')).toBe('text');
  expect(htmlToText('<script>never closed')).toBe('');
});

test('stops at the cap', () => {
  expect(htmlToText(`<p>${'a'.repeat(100)}</p>`, 10)).toBe('a'.repeat(10));
});

test('a hostile document costs time in proportion to its length', () => {
  const started = performance.now();
  htmlToText('<a'.repeat(500_000));
  htmlToText(`${'<script>'.repeat(200_000)}x`);
  htmlToText('&#'.repeat(500_000));
  htmlToText('&ampx'.repeat(500_000));
  expect(performance.now() - started).toBeLessThan(2000);
});

test('tidy collapses spaces and empty lines and drops control characters', () => {
  expect(tidy('  a \t b\r\n\n\n\nc\u0007d\u009b ')).toBe('a b\n\ncd');
});
