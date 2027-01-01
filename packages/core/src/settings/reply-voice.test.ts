// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { groupPatchSchema, readSettings, REPLY_VOICE_MODES } from './groups.js';
import { nearestReplySpeed, REPLY_SPEEDS, REPLY_VOICES, replyVoicesOf } from './reply-voice.js';

describe('reply voice choices (T3.3-06)', () => {
  test('the defaults of a fresh account: auto, the product voice, normal speed', () => {
    const prefs = readSettings('ai_prefs', undefined);
    expect([prefs.agent_reply_voice, prefs.tts_voice, prefs.tts_speed]).toEqual(['auto', null, 1]);
    expect(REPLY_VOICE_MODES).toEqual(['auto', 'always', 'never']);
  });

  test('every speed offered is inside the playback range of F3.3 and accepted by the group', () => {
    const patch = groupPatchSchema('ai_prefs');
    for (const speed of REPLY_SPEEDS) {
      expect(speed).toBeGreaterThanOrEqual(0.8);
      expect(speed).toBeLessThanOrEqual(1.5);
      expect(patch.safeParse({ tts_speed: speed }).success).toBe(true);
    }
    expect(REPLY_SPEEDS).toContain(1);
    expect([...REPLY_SPEEDS]).toEqual([...REPLY_SPEEDS].toSorted((a, b) => a - b));
  });

  test.each([
    [1, 1],
    [0.5, 0.8],
    [2, 1.5],
    [1.2, 1.25],
    [1.05, 1],
    [0.85, 0.8],
    [1.4, 1.5],
  ])('a stored speed of %s shows as %s', (stored, shown) => {
    expect(nearestReplySpeed(stored)).toBe(shown);
  });

  test('every mode and voice id the picker writes is accepted by the group', () => {
    const patch = groupPatchSchema('ai_prefs');
    for (const mode of REPLY_VOICE_MODES) {
      expect(patch.safeParse({ agent_reply_voice: mode }).success).toBe(true);
    }
    for (const { id } of replyVoicesOf('Kore')) {
      expect(patch.safeParse({ tts_voice: id }).success).toBe(true);
    }
    expect(patch.safeParse({ tts_voice: null }).success).toBe(true);
    expect(patch.safeParse({ agent_reply_voice: 'sometimes' }).success).toBe(false);
  });

  test('no voice is offered before the bake-off; a stored voice that is not listed is still shown', () => {
    expect(REPLY_VOICES).toEqual([]);
    expect(replyVoicesOf(null)).toEqual([]);
    expect(replyVoicesOf('Kore')).toEqual([{ id: 'Kore', name: 'Kore' }]);
    const listed = [{ id: 'salma', name: 'Salma' }];
    expect(replyVoicesOf('salma', listed)).toBe(listed);
    expect(replyVoicesOf('other', listed)).toEqual([...listed, { id: 'other', name: 'other' }]);
  });
});
