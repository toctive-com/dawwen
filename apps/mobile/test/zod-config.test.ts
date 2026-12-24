// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';
import '../src/zod-config';

test('zod never tries `new Function`, which the security policy of the app refuses', () => {
  expect(z.config().jitless).toBe(true);
});
