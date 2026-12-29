// SPDX-License-Identifier: AGPL-3.0-only
// The browser's half of the unread badge (F4.3 Behavior 8): the count before the title of the tab. Phones put it on the
// app icon (notifications.test.tsx).
import type * as AppBadge from '../src/notifications/app-badge';

const { showUnreadCount } = jest.requireActual<typeof AppBadge>(
  '../src/notifications/app-badge.ts',
);

const page = { title: 'دوّن' };

beforeEach(() => {
  page.title = 'دوّن';
  Object.defineProperty(globalThis, 'document', { value: page, configurable: true });
});
afterEach(() => Reflect.deleteProperty(globalThis, 'document'));

test('the count goes before the title, and changes there without piling up', () => {
  showUnreadCount(3, '3');
  expect(page.title).toBe('(3) دوّن');
  showUnreadCount(120, '٩٩+');
  expect(page.title).toBe('(٩٩+) دوّن');
});

test('no unread notification gives the title back as it was', () => {
  showUnreadCount(2, '2');
  showUnreadCount(0, '');
  expect(page.title).toBe('دوّن');
});

test('a title of the page that changes meanwhile keeps the change', () => {
  showUnreadCount(1, '1');
  page.title = `(1) Dawwen`;
  showUnreadCount(4, '4');
  expect(page.title).toBe('(4) Dawwen');
});

test('without a document, as while rendering on the server, nothing happens', () => {
  Reflect.deleteProperty(globalThis, 'document');
  expect(() => showUnreadCount(1, '1')).not.toThrow();
});
