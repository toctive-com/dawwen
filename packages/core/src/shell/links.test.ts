// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import {
  appLinkPaths,
  deepLinkTable,
  type Destination,
  destinations,
  linkPath,
  resolveRoute,
  SETTINGS_SECTION_IDS,
} from '../index.js';

const PERSON = '01900000-0000-7000-9000-000000000021';
/** A link to the destination: a part with fixed values takes the first, any other part an id. */
const pathOf = (d: Destination) =>
  d.route.replaceAll(/:([a-zA-Z]+)/g, (_, name: string) => d.params?.[name]?.[0] ?? PERSON);
const resolve = (link: string) => {
  const route = resolveRoute(destinations(), link);
  return route && { id: route.destination.id, params: route.params, query: route.query };
};

test('[F4.7-AC7] every registered route resolves from its own link, on a phone and on the web', () => {
  for (const d of destinations()) {
    const path = pathOf(d);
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
  ['dawwen://w/tags', { id: 'tags', params: {}, query: {} }],
  [
    `https://dawwen.toctive.com/w/${PERSON}/groups`,
    { id: 'project-groups', params: { workspaceId: PERSON }, query: {} },
  ],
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
  ['dawwen://settings', { id: 'settings', params: {}, query: {} }],
  ['dawwen://settings/usage', { id: 'settings-section', params: { section: 'usage' }, query: {} }],
  [
    'https://dawwen.toctive.com/settings/ai-models',
    { id: 'settings-section', params: { section: 'ai-models' }, query: {} },
  ],
  [`dawwen://i/${PERSON}`, { id: 'item', params: { itemId: PERSON }, query: {} }],
  [
    // The same id in upper case: the databases would not find it, so it is read in lower case.
    `https://dawwen.toctive.com/i/${PERSON.toUpperCase()}`,
    { id: 'item', params: { itemId: PERSON }, query: {} },
  ],
  [
    `dawwen://people/${PERSON.toUpperCase()}`,
    { id: 'person', params: { personId: PERSON }, query: {} },
  ],
  // The brief notification and car mode (F5.2 Behavior 5, 8): a day or `today`, and playing without a tap.
  [
    'dawwen://brief/today?autoplay=1',
    { id: 'brief', params: { date: 'today' }, query: { autoplay: '1' } },
  ],
  ['dawwen://brief/2027-01-03', { id: 'brief', params: { date: '2027-01-03' }, query: {} }],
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
  'dawwen://i',
  'dawwen://i/a/b',
  'dawwen://i/%3Cscript%3E',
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
  expect(table.find((row) => row.id === 'item')).toMatchObject({
    deepLink: 'dawwen://i/:itemId',
    webLink: 'https://dawwen.toctive.com/i/:itemId',
    owner: 'F4.2',
  });
  expect(table.map((row) => row.id)).toEqual(destinations().map((d) => d.id));
});

test('the app links cover the sign-in link and every destination, a parameter as a wildcard', () => {
  expect(appLinkPaths(destinations())).toEqual([
    '/auth/*',
    '/today',
    '/inbox',
    '/search',
    '/w',
    '/w/tags',
    '/w/*',
    '/p/*',
    '/people',
    '/people/new',
    '/people/*',
    '/me',
    '/settings',
    '/settings/*',
    '/i/*',
    '/brief/*',
  ]);
});

test('[T0.9-01] the section of a link is read in lower case', () => {
  for (const link of ['dawwen://settings/USAGE', 'https://dawwen.toctive.com/settings/Ai-Models']) {
    expect(resolve(link)?.params, link).toEqual({
      section: link.slice(link.lastIndexOf('/') + 1).toLowerCase(),
    });
  }
});

test('[T0.9-01] every section of Settings has a link, and only those do', () => {
  for (const id of SETTINGS_SECTION_IDS) {
    expect(resolve(`dawwen://settings/${id}`)?.params, id).toEqual({ section: id });
  }
  for (const link of ['dawwen://settings/letters', '/settings/usage/x']) {
    expect(resolve(link), link).toBeNull();
  }
});
