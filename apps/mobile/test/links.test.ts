// SPDX-License-Identifier: AGPL-3.0-only
// Every link that opens the app is rebuilt from the route registry before the router reads it (E4 F4.7 Behavior 2).
import { redirectSystemPath } from '../app/+native-intent';
import { LINK_NOT_FOUND, webRedirectOf } from '../src/shell/links';

const PERSON = '01900000-0000-7000-9000-000000000021';
const open = (path: string) => redirectSystemPath({ path, initial: true });

test.each([
  ['dawwen://people?filter=waiting', '/people?filter=waiting'],
  ['https://dawwen.toctive.com/inbox?segment=unfiled', '/inbox?segment=unfiled'],
  [`dawwen://people/${PERSON}`, `/people/${PERSON}`],
  [
    '/search?q=%D9%81%D8%A7%D8%AA%D9%88%D8%B1%D8%A9',
    '/search?q=%D9%81%D8%A7%D8%AA%D9%88%D8%B1%D8%A9',
  ],
  ['dawwen://today/', '/today'],
  ['dawwen://', '/'],
])('[F4.7-AC7] %s opens %s', (link, path) => {
  expect(open(link)).toBe(path);
});

test.each([
  [
    'an undeclared name',
    'dawwen://people?filter=waiting&sort=name&token=x',
    '/people?filter=waiting',
  ],
  ['a value not allowed', 'dawwen://inbox?segment=spam', '/inbox'],
  ['a name given twice', 'dawwen://inbox?segment=review&segment=unfiled', '/inbox'],
  ['a fragment', `https://dawwen.toctive.com/people/${PERSON}?x=1#y`, `/people/${PERSON}`],
  [
    'parameters on a page that declares none',
    'dawwen://today?redirect=https://example.com',
    '/today',
  ],
])('drops %s', (_, link, path) => {
  expect(open(link)).toBe(path);
});

test.each([
  ['a look-alike host', 'https://dawwen.toctive.com.example.com/today'],
  ['a user part before another host', 'https://dawwen.toctive.com@example.com/today'],
  ['plain http', 'http://dawwen.toctive.com/today'],
  ['another scheme', 'javascript://dawwen.toctive.com/today'],
  ['an over-long link', `dawwen://search?q=${'a'.repeat(3000)}`],
  ['an over-long path', `/people/${'a'.repeat(5000)}`],
  ['a place this build does not have', 'dawwen://letters'],
  ['a bad id', 'dawwen://people/%3Cscript%3E'],
  ['a page of development with a bad name', 'dawwen://dev/%3Cscript%3E'],
])('%s opens Today with the not-found toast', (_, link) => {
  expect(open(link)).toBe(LINK_NOT_FOUND);
});

test('the emailed sign-in link keeps its page, and its token stays in the link it came with', () => {
  expect(open('https://dawwen.toctive.com/auth/verify#t=abc')).toBe('/auth/verify');
});

test.each([
  ['dawwen://sign-in?email=a@example.com', '/sign-in'],
  ['dawwen://passkeys?add=1', '/passkeys'],
  ['dawwen://dev/layout/start?x=1', '/dev/layout/start'],
])('a page of the app that takes no values opens by its path only: %s', (link, path) => {
  expect(open(link)).toBe(path);
});

test('a capture link opens its path without its values, which the screen checks itself', () => {
  expect(open('dawwen://capture/text?source=share&evil=1')).toBe('/capture/text');
});

test.each([
  ['/people?filter=waiting', null],
  ['/today', null],
  ['/people?filter=waiting&sort=name', '/people?filter=waiting'],
  ['/inbox?segment=spam', '/inbox'],
  ['/inbox?segment=review&segment=review', '/inbox'],
  ['/sign-in?x=1', null],
  ['/letters?x=1', null],
])('in a browser %s is replaced by %s', (address, redirect) => {
  expect(webRedirectOf(address)).toBe(redirect);
});
