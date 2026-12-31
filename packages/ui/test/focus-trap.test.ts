// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, expect, test } from 'vitest';
import { containFocus as contain, type FocusPanel, rememberFocus } from '../src/index.js';

// The package knows only the parts of the page it uses (no types of a browser), as the app does when it calls these.
const containFocus = (panel: HTMLElement) => contain(panel as unknown as FocusPanel);
const page = () => document as unknown as FocusPanel['ownerDocument'];

afterEach(() => {
  document.body.innerHTML = '';
});

/** A page with a row, and a panel above it with a title, two buttons and a hidden one. */
function setUp() {
  document.body.innerHTML = `
    <div id="page"><div id="row" tabindex="0">Row</div><button id="behind">Behind</button></div>
    <div id="panel" role="dialog" aria-modal="true">
      <div id="title" tabindex="-1">Details</div>
      <button id="first">Complete</button>
      <div aria-hidden="true"><div tabindex="0" id="hidden">Handle</div></div>
      <div id="last" tabindex="0" aria-disabled="false">Close</div>
    </div>`;
  const get = (id: string) => document.getElementById(id)!;
  return { get, panel: get('panel') };
}

/** Presses Tab as a browser would, which moves on by itself unless the page prevents it. */
const tab = (shiftKey = false) => {
  const event = new KeyboardEvent('keydown', {
    key: 'Tab',
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  document.activeElement?.dispatchEvent(event);
  return event.defaultPrevented;
};

test('Tab past the last stop goes to the first, and Shift+Tab before the first to the last', () => {
  const { get, panel } = setUp();
  const stop = containFocus(panel);
  get('last').focus();
  expect(tab()).toBe(true);
  expect(document.activeElement).toBe(get('first'));
  expect(tab(true)).toBe(true);
  expect(document.activeElement).toBe(get('last'));
  // In between, the browser moves on its own.
  get('first').focus();
  expect(tab()).toBe(false);
  // From the title, back is the last stop; a hidden element is no stop.
  get('title').focus();
  expect(tab(true)).toBe(true);
  expect(document.activeElement).toBe(get('last'));
  stop();
  get('last').focus();
  expect(tab()).toBe(false);
});

test('the focus does not stay on the page behind the panel', () => {
  const { get, panel } = setUp();
  const stop = containFocus(panel);
  get('behind').focus();
  expect(document.activeElement).toBe(get('first'));
  stop();
  get('behind').focus();
  expect(document.activeElement).toBe(get('behind'));
});

test('a menu opened from the panel keeps its own keys and focus', () => {
  const { get, panel } = setUp();
  const menu = document.createElement('div');
  menu.setAttribute('aria-modal', 'true');
  menu.innerHTML = '<div role="menuitem" tabindex="0" id="entry">Urgent</div>';
  document.body.append(menu);
  const stop = containFocus(panel);
  get('entry').focus();
  expect(document.activeElement).toBe(get('entry'));
  expect(tab()).toBe(false);
  stop();
});

test('the focus goes back to what opened the panel, if it is still there', () => {
  const { get } = setUp();
  get('row').focus();
  const restore = rememberFocus(page());
  get('first').focus();
  restore();
  expect(document.activeElement).toBe(get('row'));
  get('first').focus();
  const restoreGone = rememberFocus(page());
  get('panel').remove();
  restoreGone();
  expect(document.activeElement).toBe(document.body);
});
