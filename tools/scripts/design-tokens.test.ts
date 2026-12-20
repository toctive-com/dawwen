// SPDX-License-Identifier: AGPL-3.0-only
import { tokensCss } from '@dawwen/ui/tokens-css';
import { expect, test } from 'vitest';

const HEADER = `/* SPDX-License-Identifier: AGPL-3.0-only */
/* Generated from packages/ui/src/tokens.ts by \`pnpm design-tokens\`. Do not edit. */
`;

test('the web app has the current design tokens', async () => {
  const file = '../../apps/mobile/public/tokens.css';
  await expect(HEADER + tokensCss()).toMatchFileSnapshot(file);
});
