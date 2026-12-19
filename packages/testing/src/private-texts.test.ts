// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { findPrivateTexts, PRIVATE_TEXTS } from './index.js';

test('finds a private text in every form', () => {
  const { arabic, email, english } = PRIVATE_TEXTS;
  expect(findPrivateTexts(JSON.stringify(PRIVATE_TEXTS))).toEqual(Object.keys(PRIVATE_TEXTS));
  expect(findPrivateTexts(`/v1/search?q=${encodeURIComponent(arabic)}`)).toEqual(['arabic']);
  expect(findPrivateTexts(new URLSearchParams({ q: english }).toString())).toEqual(['english']);
  expect(findPrivateTexts('"\\u0627\\u0644\\u0645\\u0648\\u0631\\u062f"')).toEqual(['arabic']);
  expect(findPrivateTexts(encodeURIComponent(email))).toEqual(['email']);
  expect(findPrivateTexts('for the contract')).toEqual(['english']);
  expect(findPrivateTexts('{"trace_id":"a5678b"}')).toEqual([]);
  expect(findPrivateTexts('{"msg":"Request done","status":200}')).toEqual([]);
});
