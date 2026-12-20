// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, test } from 'vitest';
import {
  isKeptByBrowsers,
  type KeyBinding,
  keysText,
  matchesKeys,
  type PressedKey,
} from '../src/index.js';

const PALETTE: KeyBinding = { code: 'KeyK', mod: true, on: ['web', 'desktop'] };
const DUE: KeyBinding = { code: 'KeyD', on: ['web', 'desktop'] };
const PC = { place: 'web', isMac: false } as const;
const MAC = { place: 'web', isMac: true } as const;

/** Presses a key on an element and gives the event that the page got. */
function press(init: KeyboardEventInit, html = '<button id="at"></button>'): PressedKey {
  document.body.innerHTML = html;
  let got: KeyboardEvent | undefined;
  document.addEventListener('keydown', (event) => (got = event), { once: true });
  document
    .querySelector('#at')!
    .dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
  return got!;
}
afterEach(() => {
  document.body.innerHTML = '';
});

describe('matchesKeys', () => {
  test.each([
    ['English', 'k'],
    ['Arabic', 'ن'],
  ])('finds the place of the key in the %s layout', (_layout, key) => {
    expect(matchesKeys(press({ key, code: 'KeyK', ctrlKey: true }), PALETTE, PC)).toBe(true);
    expect(matchesKeys(press({ key, code: 'KeyJ', ctrlKey: true }), PALETTE, PC)).toBe(false);
  });

  test('uses Cmd on a Mac and Ctrl elsewhere', () => {
    const cmd = press({ code: 'KeyK', metaKey: true });
    const ctrl = press({ code: 'KeyK', ctrlKey: true });
    expect([matchesKeys(cmd, PALETTE, MAC), matchesKeys(ctrl, PALETTE, MAC)]).toEqual([
      true,
      false,
    ]);
    expect([matchesKeys(cmd, PALETTE, PC), matchesKeys(ctrl, PALETTE, PC)]).toEqual([false, true]);
  });

  test.each([{ shiftKey: true }, { altKey: true }, { metaKey: true }])(
    'is another shortcut with %o',
    (more) => {
      expect(matchesKeys(press({ code: 'KeyK', ctrlKey: true, ...more }), PALETTE, PC)).toBe(false);
    },
  );

  test('leaves AltGr to the characters that people write with it', () => {
    const onPc = press({ code: 'KeyK', ctrlKey: true, altKey: true, modifierAltGraph: true });
    expect(matchesKeys(onPc, { ...PALETTE, alt: true }, PC)).toBe(false);
    expect(matchesKeys(press({ code: 'KeyD', modifierAltGraph: true }), DUE, PC)).toBe(false);
  });

  test('works only where the shortcut belongs', () => {
    const binding: KeyBinding = { code: 'KeyN', mod: true, on: ['desktop'] };
    const event = press({ code: 'KeyN', ctrlKey: true });
    expect(matchesKeys(event, binding, PC)).toBe(false);
    expect(matchesKeys(event, binding, { place: 'desktop', isMac: false })).toBe(true);
  });

  test.each([
    ['a field', '<input id="at">', false],
    ['a long field', '<textarea id="at"></textarea>', false],
    ['rich text', '<div contenteditable="true"><b id="at"></b></div>', false],
    ['a switch', '<input id="at" type="checkbox">', true],
    ['a button', '<button id="at"></button>', true],
  ])('in %s, a letter alone works: %#', (_name, html, works) => {
    expect(matchesKeys(press({ code: 'KeyD' }, html), DUE, PC)).toBe(works);
    expect(matchesKeys(press({ code: 'KeyK', ctrlKey: true }, html), PALETTE, PC)).toBe(true);
    expect(matchesKeys(press({ code: 'Escape' }, html), { code: 'Escape', on: ['web'] }, PC)).toBe(
      true,
    );
  });

  test.each([{ isComposing: true }, { keyCode: 229 }])(
    'leaves the keys to an input method that is writing a word: %o',
    (how) => {
      const event = press({ code: 'Escape', ...how });
      expect(matchesKeys(event, { code: 'Escape', on: ['web'] }, PC)).toBe(false);
    },
  );

  test('leaves undo to a field', () => {
    const undo: KeyBinding = { code: 'KeyZ', mod: true, whileWriting: false, on: ['web'] };
    const keys = { code: 'KeyZ', ctrlKey: true };
    expect(matchesKeys(press(keys, '<textarea id="at"></textarea>'), undo, PC)).toBe(false);
    expect(matchesKeys(press(keys), undo, PC)).toBe(true);
  });

  test('Enter presses a button and is no shortcut there', () => {
    const open: KeyBinding = { code: 'Enter', on: ['web'] };
    const row = (role: string) => `<div role="${role}"><b id="at"></b></div>`;
    expect(matchesKeys(press({ code: 'Enter' }, row('button')), open, PC)).toBe(false);
    expect(matchesKeys(press({ code: 'Enter' }, row('listitem')), open, PC)).toBe(true);
    const complete = { ...open, mod: true };
    expect(matchesKeys(press({ code: 'Enter', ctrlKey: true }), complete, PC)).toBe(true);
  });

  test('ignores a key that a part of the page has used', () => {
    const used = new KeyboardEvent('keydown', { code: 'KeyD', cancelable: true });
    expect(matchesKeys(used, DUE, PC)).toBe(true);
    used.preventDefault();
    expect(matchesKeys(used, DUE, PC)).toBe(false);
  });

  test('knows the number block, unless its keys move the cursor', () => {
    const urgent: KeyBinding = { code: 'Digit4', on: ['web'] };
    expect(matchesKeys(press({ code: 'Numpad4', key: '4' }), urgent, PC)).toBe(true);
    expect(matchesKeys(press({ code: 'Numpad4', key: '٤' }), urgent, PC)).toBe(true);
    expect(matchesKeys(press({ code: 'Numpad4', key: 'ArrowLeft' }), urgent, PC)).toBe(false);
    const complete: KeyBinding = { code: 'Enter', mod: true, on: ['web'] };
    expect(matchesKeys(press({ code: 'NumpadEnter', ctrlKey: true }), complete, PC)).toBe(true);
  });

  test('works while nothing has the focus', () => {
    expect(matchesKeys({ ...plain, target: null }, DUE, PC)).toBe(true);
    expect(matchesKeys({ ...plain, target: document }, DUE, PC)).toBe(true);
  });
});

const plain: PressedKey = {
  code: 'KeyD',
  key: 'd',
  keyCode: 68,
  defaultPrevented: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  isComposing: false,
  target: null,
  getModifierState: () => false,
};

test('the text of a shortcut does not depend on how it is written', () => {
  expect(keysText({ shift: true, mod: true, alt: true, code: 'KeyN' })).toBe('Mod+Alt+Shift+KeyN');
  expect(keysText({ code: 'KeyN', mod: true, shift: false })).toBe('Mod+KeyN');
});

test('browsers keep some keys, but only from web pages', () => {
  const incognito = { code: 'KeyN', mod: true, shift: true } as const;
  expect(isKeptByBrowsers({ ...incognito, on: ['web', 'desktop'] })).toBe(true);
  expect(isKeptByBrowsers({ ...incognito, on: ['desktop'] })).toBe(false);
  // The change of the business (T4.1-06).
  expect(isKeptByBrowsers({ code: 'Digit1', mod: true, on: ['web'] })).toBe(false);
  expect(isKeptByBrowsers({ code: 'ArrowLeft', mod: true, alt: true, on: ['web'] })).toBe(true);
});
