// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { appLinkPaths, deepLinkTable, destinations, linkPath, resolveRoute } from '../index.js';

const PERSON = '01900000-0000-7000-9000-000000000021';
const resolve = (link: string) => {
  const route = resolveRoute(destinations(), link);
  return route && { id: route.destination.id, params: route.params, query: route.query };
};

test('[F4.7-AC7] every registered route resolves from its own link, on a phone and on the web', () => {
  for (const d of destinations()) {
    const path = d.route.replaceAll(/:[a-zA-Z]+/g, PERSON);
    for (const link of [`dawwen:/${path}`, `https://dawwen.toctive.com${path}`, path]) {
      expect(resolve(link)?.id, link).toBe(d.id);
    }
  }
});

test.each([
  ['dawwen://people', { id: 'people', params: {}, query: {} }],
  ['dawwen://people?filter=waiting', { id: 'people', params: {}, query: { filter: 'waiting' } }],
  [`dawwen://people/${PERSON}`, { id: 'person', params: { personId: PERSON }, query: {} }],
  [`dawwen://w/${PERSON}`, { id: 'workspace', params: { workspaceId: PERSON }, query: {} }],
  [
    `https://dawwen.toctive.com/p/${PERSON}`,
    { id: 'project', params: { projectId: PERSON }, query: {} },
  ],
  [
    'https://dawwen.toctive.com/inbox?segment=unfiled',
    { id: 'inbox', params: {}, query: { segment: 'unfiled' } },
  ],
  [
    '/search?q=%D9%81%D8%A7%D8%AA%D9%88%D8%B1%D8%A9+%D8%A7%D9%84%D9%85%D9%88%D8%B1%D8%AF',
    {
      id: 'search',
      params: {},
      query: { q: 'فاتورة المورد' },
    },
  ],
  ['/today/', { id: 'today', params: {}, query: {} }],
  ['/today#top', { id: 'today', params: {}, query: {} }],
])('%s opens its destination', (link, expected) => {
  expect(resolve(link)).toEqual(expected);
});

test.each([
  ['an unknown value', 'dawwen://inbox?segment=spam', {}],
  ['an unknown name', 'dawwen://people?sort=name', {}],
  ['a name given twice', 'dawwen://inbox?segment=review&segment=unfiled', {}],
  ['bad encoding', 'dawwen://search?q=%E0%A4%A', {}],
  ['text that is too long', `dawwen://search?q=${'a'.repeat(501)}`, {}],
])('drops %s and still opens the destination', (_, link, query) => {
  expect(resolve(link)?.query).toEqual(query);
});

test.each([
  'dawwen://letters',
  'dawwen://people/a/b',
  'dawwen://people/<script>',
  'https://example.com/today',
  'https://dawwen.toctive.com.example.com/today',
  'https://dawwen.toctive.com@example.com/today',
  'http://dawwen.toctive.com/today',
  'today',
  `dawwen://today?${'a'.repeat(3000)}`,
])('%s is no registered destination', (link) => {
  expect(resolve(link)).toBeNull();
});

test.each([
  ['dawwen://auth/verify#t=abc', '/auth/verify'],
  ['https://dawwen.toctive.com/auth/verify?x=1', '/auth/verify'],
  ['dawwen://', '/'],
  ['https://dawwen.toctive.com/', '/'],
  ['https://dawwen.toctive.com.example.com/', null],
  [`/today?${'a'.repeat(3000)}`, null],
])('the path of %s is %s', (link, path) => {
  expect(linkPath(link)).toBe(path);
});

test('the deep-link table names both links of each destination', () => {
  const table = deepLinkTable(destinations());
  expect(table.find((row) => row.id === 'inbox')).toEqual({
    id: 'inbox',
    deepLink: 'dawwen://inbox?segment=review|unfiled|processing|notifications',
    webLink: 'https://dawwen.toctive.com/inbox?segment=review|unfiled|processing|notifications',
    owner: 'F4.7',
    milestone: 'M1',
  });
  expect(table.find((row) => row.id === 'person')?.deepLink).toBe('dawwen://people/:personId');
  expect(table.map((row) => row.id)).toEqual(destinations().map((d) => d.id));
});

test('the app links cover the sign-in link and every destination, a parameter as a wildcard', () => {
  expect(appLinkPaths(destinations())).toEqual([
    '/auth/*',
    '/today',
    '/inbox',
    '/search',
    '/w',
    '/w/*',
    '/p/*',
    '/people',
    '/people/new',
    '/people/*',
    '/me',
    '/settings',
  ]);
});
