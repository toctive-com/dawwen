// SPDX-License-Identifier: AGPL-3.0-only
import type { ActiveScope } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { applyClientAction } from './index.js';

const WORKSPACE = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';

/** Handlers that record what they were asked to do. */
function handlers() {
  const scopes: ActiveScope[] = [];
  return {
    scopes,
    handlers: {
      setScope: (scope: ActiveScope) => {
        scopes.push(scope);
        return Promise.resolve();
      },
    },
  };
}

describe('[T4.1-09] the client_action directive of a tool result', () => {
  test('set_scope of workspaces.switch sets the active scope to the business', async () => {
    const { scopes, handlers: on } = handlers();
    const directive = { type: 'set_scope', scope: { kind: 'workspace', id: WORKSPACE } };
    expect(await applyClientAction(directive, on)).toEqual({
      status: 'applied',
      type: 'set_scope',
    });
    expect(scopes).toEqual([{ kind: 'workspace', id: WORKSPACE }]);
  });

  test('set_scope to the portfolio shows all businesses', async () => {
    const { scopes, handlers: on } = handlers();
    await applyClientAction({ type: 'set_scope', scope: { kind: 'portfolio' } }, on);
    expect(scopes).toEqual([{ kind: 'portfolio' }]);
  });

  test('no directive, or one of a newer server, changes nothing', async () => {
    const { scopes, handlers: on } = handlers();
    for (const directive of [
      null,
      undefined,
      'set_scope',
      42,
      {},
      { type: 'open_view', query: {} },
    ]) {
      expect(await applyClientAction(directive, on)).toEqual({ status: 'ignored' });
    }
    expect(scopes).toEqual([]);
  });

  test('a malformed set_scope changes nothing: a handle is no id, and no extra keys', async () => {
    const { scopes, handlers: on } = handlers();
    for (const scope of [
      { kind: 'workspace', id: 'W1' },
      { kind: 'workspace' },
      { kind: 'everything' },
      { kind: 'portfolio', id: WORKSPACE },
    ]) {
      expect(await applyClientAction({ type: 'set_scope', scope }, on)).toEqual({
        status: 'invalid',
        type: 'set_scope',
      });
    }
    expect(scopes).toEqual([]);
  });

  test('a store that refuses is the caller’s to show', async () => {
    const refused = new Error('signed out');
    await expect(
      applyClientAction(
        { type: 'set_scope', scope: { kind: 'portfolio' } },
        { setScope: () => Promise.reject(refused) },
      ),
    ).rejects.toBe(refused);
  });
});
