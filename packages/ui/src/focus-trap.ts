// SPDX-License-Identifier: AGPL-3.0-only
// The keyboard inside something that covers the page in a browser, when it is no `Window`: a screen of its own above
// the one it came from, such as the item sheet of the app. A `Modal` of react-native-web does this for a `Window`.
// Web only: these functions take the elements of the page.

// Only what this file needs: the types of a browser are not there, because phones run this package too.
interface Element {
  contains(other: Element): boolean;
  closest(selector: string): Element | null;
  querySelectorAll(selector: string): Iterable<Element>;
  getAttribute(name: string): string | null;
  /** Only an element of HTML or SVG has it. */
  focus?(): void;
}
interface Page {
  activeElement: Element | null;
  body: unknown;
  addEventListener: (type: string, listener: (event: never) => void, capture: boolean) => void;
  removeEventListener: (type: string, listener: (event: never) => void, capture: boolean) => void;
}
interface KeyEvent {
  key: string;
  shiftKey: boolean;
  defaultPrevented: boolean;
  preventDefault: () => void;
}
interface FocusEvent {
  target: unknown;
}
/** The panel: an element of the page. */
export interface FocusPanel extends Element {
  ownerDocument: Page;
}

/** What Tab stops at, as a browser decides it, apart from layout. */
const TABBABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const tabbablesOf = (panel: Element): Element[] =>
  [...panel.querySelectorAll(TABBABLE)].filter(
    (element) =>
      element.closest('[aria-hidden="true"]') === null &&
      element.getAttribute('aria-disabled') !== 'true',
  );

const isElement = (value: unknown): value is Element =>
  typeof value === 'object' && value !== null && 'closest' in value;

/** A window opened from inside the panel, such as the menu of a chip, which a browser shows outside it. */
const isInOtherWindow = (element: Element, panel: Element): boolean => {
  const window = element.closest('[aria-modal="true"]');
  return window !== null && window !== panel && !panel.contains(window);
};

/**
 * Keeps Tab and Shift+Tab inside `panel`: past the last stop it goes to the first, before the first to the last. When
 * the focus lands on the page behind it (a click there), it comes back to the first stop. A window opened from inside,
 * such as a menu, keeps the keys while it is open. Returns the function that lets go.
 */
export function containFocus(panel: FocusPanel): () => void {
  const page = panel.ownerDocument;
  const onKeyDown = (event: KeyEvent) => {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    const active = page.activeElement;
    if (active && isInOtherWindow(active, panel)) return;
    const stops = tabbablesOf(panel);
    if (stops.length === 0) {
      event.preventDefault();
      return;
    }
    const isInside = active !== null && panel.contains(active);
    const at = active ? stops.indexOf(active) : -1;
    let next: Element | undefined;
    if (event.shiftKey) {
      // From the title, which takes the focus without being a stop of its own, back is also the last stop.
      if (!isInside || at <= 0) next = stops[stops.length - 1];
    } else if (!isInside || at === stops.length - 1) next = stops[0];
    if (next) {
      event.preventDefault();
      next.focus?.();
    }
  };
  const onFocusIn = (event: FocusEvent) => {
    const { target } = event;
    if (!isElement(target) || panel.contains(target) || isInOtherWindow(target, panel)) return;
    (tabbablesOf(panel)[0] ?? panel).focus?.();
  };
  page.addEventListener('keydown', onKeyDown, true);
  page.addEventListener('focusin', onFocusIn, true);
  return () => {
    page.removeEventListener('keydown', onKeyDown, true);
    page.removeEventListener('focusin', onFocusIn, true);
  };
}

/**
 * Remembers what has the focus now, such as the row that opened the panel. The returned function gives the focus back
 * to it when the panel goes, if it is still on the page.
 */
export function rememberFocus(page: Page): () => void {
  const opener = page.activeElement;
  return () => {
    if (opener && opener !== page.body && (opener as { isConnected?: boolean }).isConnected)
      opener.focus?.();
  };
}
