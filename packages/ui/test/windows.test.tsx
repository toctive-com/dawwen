// SPDX-License-Identifier: AGPL-3.0-only
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  Dialog,
  Sheet,
  Text,
  TOAST_MILLISECONDS,
  ToastProvider,
  type Toasts,
  useToast,
  useToastInset,
} from '../src/index.js';
import { show } from './show.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const press = (element: Element) => {
  fireEvent.mouseDown(element, { button: 0, buttons: 1 });
  fireEvent.mouseUp(element, { button: 0 });
};
/** The window is ready when its animation ends, which jsdom does not play. */
const ready = (element: Element) => {
  for (let at: Element | null = element; at; at = at.parentElement) {
    // React listens to the second name in jsdom, which has no `animation` style.
    fireEvent.animationEnd(at);
    fireEvent(at, new Event('webkitAnimationEnd', { bubbles: true }));
  }
};

test('a dialog asks a question, and Esc and the dark page are the harmless answer', () => {
  const onClose = vi.fn();
  const onDelete = vi.fn();
  const dialog = (isOpen: boolean) => (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="تحذف التسجيل؟"
      message="مش هيرجع تاني"
      actions={[
        { label: 'سيبه', kind: 'secondary', onPress: onClose },
        { label: 'احذف', kind: 'danger', onPress: onDelete },
      ]}
    />
  );
  const { update } = show(dialog(false));
  expect(screen.queryByText('تحذف التسجيل؟')).toBeNull();
  update(dialog(true));
  ready(screen.getByText('تحذف التسجيل؟'));
  expect(screen.getByRole('dialog', { name: 'تحذف التسجيل؟' }).getAttribute('aria-modal')).toBe(
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: 'احذف' }));
  expect(onDelete).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyUp(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  press(screen.getByTestId('backdrop'));
  expect(onClose).toHaveBeenCalledTimes(2);
});

test('a dialog that is open from the start is ready at once for people who want less motion', () => {
  const plain = window.matchMedia.bind(window);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
    Object.assign(plain(query), { matches: query === '(prefers-reduced-motion: reduce)' }),
  );
  const onClose = vi.fn();
  show(
    <Dialog
      isOpen
      onClose={onClose}
      title="Delete?"
      message="It will not come back"
      actions={[{ label: 'Keep it', onPress: onClose }]}
    />,
  );
  expect(screen.getByRole('dialog', { name: 'Delete?' })).toBeTruthy();
  fireEvent.keyUp(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('a sheet is outside the page but keeps the direction of the place that opened it', () => {
  const onClose = vi.fn();
  const { container } = show(
    <Sheet isOpen onClose={onClose} title="Details" closeLabel="Close" footer={<Text>Below</Text>}>
      <Text>Inside</Text>
    </Sheet>,
    'ltr',
  );
  const content = screen.getByText('Inside');
  expect(container.contains(content)).toBe(false);
  expect(content.closest('[dir="ltr"]')).not.toBeNull();
  expect(screen.getByText('Below')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

/** The widest limit on the way from a text up to its window: the panel's. */
const capOf = (text: string): string | undefined => {
  for (let at = screen.getByText(text).parentElement; at; at = at.parentElement) {
    const cap = getComputedStyle(at).maxWidth;
    if (cap && cap !== 'none') return cap;
  }
  return undefined;
};

test('a centred sheet is a panel of at most 560 in the middle, for tablets and computers (D-100)', () => {
  const sheet = (isCentred: boolean) => (
    <Sheet isOpen isCentred={isCentred} onClose={vi.fn()} title="Write" closeLabel="Close">
      <Text>Inside</Text>
    </Sheet>
  );
  const { update } = show(sheet(false));
  expect(capOf('Inside')).toBe('640px');
  update(sheet(true));
  expect(capOf('Inside')).toBe('560px');
});

const EVENT = { changedTouches: [{ identifier: 1 }], pointerType: 'mouse' };
let toasts: Toasts;
function Page({ inset = 0 }: { inset?: number }) {
  const current = useToast();
  useEffect(() => {
    toasts = current;
  }, [current]);
  useToastInset(inset);
  return null;
}
const page = (inset?: number) => (
  <ToastProvider closeLabel="اقفل">
    <Page {...(inset !== undefined && { inset })} />
  </ToastProvider>
);
const showToast = (message: string, actions: { label: string; onPress: () => void }[] = []) => {
  act(() => {
    toasts.show({ message, actions });
  });
};
const wait = (milliseconds: number) => {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
});

test.each([
  ['rtl', ['اتسجّل', 'اتضاف لمطعم الدقي', 'اتسجّل تاني']],
  ['ltr', ['Saved', 'Added to the restaurant', 'Saved again']],
] as const)(
  '[F0.2-AC8] three messages within 3 seconds (%s): only the newest is visible, for 8 seconds',
  (direction, messages) => {
    show(page(), direction);
    for (const message of messages) {
      showToast(message);
      expect(screen.getAllByTestId('toast')).toHaveLength(1);
      wait(1000);
    }
    expect(screen.getByTestId('toast').textContent).toBe(messages[2]);
    wait(TOAST_MILLISECONDS - 1001);
    expect(screen.getByTestId('toast')).toBeDefined();
    wait(1);
    expect(screen.queryByTestId('toast')).toBeNull();
  },
);

test.each([
  ['the mouse', 'pointerEnter', 'pointerLeave'],
  ['a finger', 'touchStart', 'touchEnd'],
  ['the keyboard', 'focus', 'blur'],
] as const)('[F0.2-AC8] a message waits for %s and then starts again', (_, start, end) => {
  show(page());
  showToast('اتسجّل');
  wait(7000);
  fireEvent[start](screen.getByTestId('toast'), EVENT);
  wait(60_000);
  fireEvent[end](screen.getByTestId('toast'), EVENT);
  wait(TOAST_MILLISECONDS - 1);
  expect(screen.getByTestId('toast')).toBeDefined();
  wait(1);
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('a newer message waits too when the mouse is still there, but a tap is not a mouse', () => {
  show(page());
  showToast('a');
  fireEvent.pointerEnter(screen.getByTestId('toast'), { pointerType: 'mouse' });
  showToast('b');
  wait(60_000);
  expect(screen.getByTestId('toast').textContent).toBe('b');
  fireEvent.click(screen.getByRole('button', { name: 'اقفل' }));
  showToast('c');
  fireEvent.pointerEnter(screen.getByTestId('toast'), { pointerType: 'touch' });
  wait(TOAST_MILLISECONDS);
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('the region that tells a message to a screen reader is there before the message', () => {
  const { container } = show(page());
  const region = container.querySelector('[aria-live="polite"]');
  expect(region?.textContent).toBe('');
  const focused = document.activeElement;
  showToast('اتسجّل');
  expect(region?.textContent).toBe('اتسجّل');
  expect(document.activeElement).toBe(focused);
});

test('an action closes the message first, so that it can show the next one', () => {
  show(page());
  showToast('اتسجّل', [
    {
      label: 'احذف التسجيل',
      onPress: () => {
        toasts.show({ message: 'اتحذف' });
      },
    },
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'احذف التسجيل' }));
  expect(screen.getByTestId('toast').textContent).toBe('اتحذف');
});

test('✕ and Esc close a message', () => {
  show(page());
  showToast('a');
  fireEvent.click(screen.getByRole('button', { name: 'اقفل' }));
  expect(screen.queryByTestId('toast')).toBeNull();
  showToast('b');
  fireEvent.keyDown(screen.getByRole('button', { name: 'اقفل' }), { key: 'Escape' });
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('a message stays above the space that a page keeps free', () => {
  const { container, update } = show(page(80));
  const bottom = () => getComputedStyle(container.querySelector('[aria-live]')!).bottom;
  expect(bottom()).toBe('96px');
  const two = (second: boolean) => (
    <ToastProvider closeLabel="اقفل">
      <Page inset={80} />
      {second && <Page inset={120} />}
    </ToastProvider>
  );
  update(two(true));
  expect(bottom()).toBe('136px');
  update(two(false));
  expect(bottom()).toBe('96px');
  update(page(0));
  expect(bottom()).toBe('16px');
});
