// SPDX-License-Identifier: AGPL-3.0-only
// The signature of the smoke's S3 requests. dev-objectstore.integration.test.ts proves that Garage accepts it.
import { expect, test } from 'vitest';
import { DEV_OBJECT_STORE } from './dev-objectstore.ts';
import { signS3 } from './dev-smoke.ts';

const URL_OF_OBJECT = new URL('http://localhost:3900/dawwen-dev/dev-smoke/1.txt');
const NOW = new Date('2026-12-25T18:48:10.123Z');

test('a request is signed for the region of Garage, the day and the headers that it sends', () => {
  const headers = signS3('PUT', URL_OF_OBJECT, DEV_OBJECT_STORE, NOW);
  expect(headers['x-amz-date']).toBe('20261225T184810Z');
  expect(headers['x-amz-content-sha256']).toBe('UNSIGNED-PAYLOAD');
  expect(headers.authorization).toMatch(
    new RegExp(
      `^AWS4-HMAC-SHA256 Credential=${DEV_OBJECT_STORE.accessKeyId}/20261225/garage/s3/aws4_request, ` +
        'SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$',
    ),
  );
});

test('the signature covers the method, the path and the secret', () => {
  const signature = (method: string, url: URL, secret: string) =>
    signS3(method, url, { ...DEV_OBJECT_STORE, secretAccessKey: secret }, NOW).authorization;
  const base = signature('PUT', URL_OF_OBJECT, DEV_OBJECT_STORE.secretAccessKey);
  expect(signature('PUT', URL_OF_OBJECT, DEV_OBJECT_STORE.secretAccessKey)).toBe(base);
  expect(signature('GET', URL_OF_OBJECT, DEV_OBJECT_STORE.secretAccessKey)).not.toBe(base);
  expect(
    signature(
      'PUT',
      new URL('http://localhost:3900/dawwen-dev/2.txt'),
      DEV_OBJECT_STORE.secretAccessKey,
    ),
  ).not.toBe(base);
  expect(signature('PUT', URL_OF_OBJECT, '1'.repeat(64))).not.toBe(base);
});
