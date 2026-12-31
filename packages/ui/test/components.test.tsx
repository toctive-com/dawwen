// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  Bidi,
  Button,
  COLORS,
  Icon,
  IconButton,
  type IconName,
  MIRRORED_ICONS,
  Text,
  TextArea,
  TextField,
} from '../src/index.js';
import { INTERFACE_ICONS } from '../src/icons/interface-icons.js';
import { WORKSPACE_ICONS } from '../src/icons/workspace-icons.js';
import { show } from './show.js';

afterEach(cleanup);

const styleOf = (element: Element) => getComputedStyle(element);
const nothing = () => undefined;

test('[F0.2-AC2] in the Arabic interface, an English title starts on the left and its neighbours on the right', () => {
  show(
    <>
      <Text isContent>Call the supplier about invoice 1500</Text>
      <Text>Settings</Text>
      <Text isContent>1500</Text>
    </>,
  );
  expect(styleOf(screen.getByText(/^Call/))).toMatchObject({ direction: 'ltr', textAlign: 'left' });
  expect(styleOf(screen.getByText('Settings'))).toMatchObject({
    direction: 'rtl',
    textAlign: 'right',
  });
  expect(styleOf(screen.getByText('1500'))).toMatchObject({ direction: 'rtl', textAlign: 'right' });
});

test('a text has the font of its letters, also when a number is a part of it', () => {
  show(
    <>
      <Text>دوّن {3}</Text>
      <Text>Dawwen {3}</Text>
    </>,
  );
  // Not the computed style: jsdom lets the `font` of a class win over the `font-family` of the element.
  expect(screen.getByText('دوّن 3').style.fontFamily).toMatch(/^"?IBM Plex Sans Arabic/);
  expect(screen.getByText('Dawwen 3').style.fontFamily).toMatch(/^"?IBM Plex Sans"?,/);
});

test('a name of another language inside a text counts for the font', () => {
  show(
    <Text testID="whole">
      Call <Bidi>أحمد</Bidi>
    </Text>,
    'ltr',
  );
  expect(screen.getByTestId('whole').style.fontFamily).toMatch(/^"?IBM Plex Sans Arabic/);
});

test('a heading can be found by a screen reader', () => {
  show(<Text isHeading>النهارده</Text>);
  expect(screen.getByRole('heading', { name: 'النهارده' })).toBeDefined();
});

test('a button does its work once, and not while it is busy or disabled', () => {
  const onPress = vi.fn();
  const { update } = show(<Button label="احفظ" icon="check" onPress={onPress} />);
  fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));
  expect(onPress).toHaveBeenCalledTimes(1);
  for (const state of [{ isBusy: true }, { isDisabled: true }]) {
    update(<Button label="احفظ" onPress={onPress} {...state} />);
    const button = screen.getByRole('button', { name: 'احفظ' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-busy')).toBe('isBusy' in state ? 'true' : 'false');
    fireEvent.click(button);
  }
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('the kinds of buttons look different', () => {
  show(
    <>
      <Button label="a" onPress={nothing} />
      <Button label="b" kind="secondary" onPress={nothing} />
      <Button label="c" kind="danger" onPress={nothing} />
      <Button label="d" kind="quiet" onPress={nothing} />
    </>,
  );
  const fills = screen.getAllByRole('button').map((button) => styleOf(button).backgroundColor);
  expect(new Set(fills).size).toBe(4);
});

test('a button with only an icon has a name, and the arrow turns around in Arabic', () => {
  const onPress = vi.fn();
  const { container, unmount } = show(
    <IconButton icon="arrow-left" label="رجوع" onPress={onPress} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'رجوع' }));
  expect(onPress).toHaveBeenCalledTimes(1);
  const turned = () => container.querySelector('[aria-hidden="true"]')?.getAttribute('style') ?? '';
  expect(turned()).toContain('scaleX(-1)');
  unmount();
  const english = show(<IconButton icon="arrow-left" label="Back" onPress={onPress} />, 'ltr');
  expect(english.container.innerHTML).not.toContain('scaleX');
});

test('every icon can be drawn', () => {
  const names = Object.keys({ ...INTERFACE_ICONS, ...WORKSPACE_ICONS }) as IconName[];
  expect(names.length).toBeGreaterThan(40);
  for (const name of names) {
    const { container, unmount } = show(<Icon name={name} />);
    expect(container.querySelector('svg')?.childElementCount, name).toBeGreaterThan(0);
    unmount();
  }
});

test('the icons that turn around exist in Lucide', () => {
  for (const name of MIRRORED_ICONS) {
    expect(() => import.meta.resolve(`lucide-react-native/icons/${name}`)).not.toThrow();
  }
});

test('a field has a label and follows the language of what is typed', () => {
  const onChangeText = vi.fn();
  show(
    <>
      <TextField label="العنوان" value="" placeholder="اكتب هنا" onChangeText={onChangeText} />
      <TextField label="الاسم" value="Ahmed" onChangeText={onChangeText} />
      <TextField label="الإيميل" value="" direction="ltr" onChangeText={onChangeText} />
    </>,
  );
  const empty = screen.getByRole('textbox', { name: 'العنوان' });
  expect(styleOf(empty)).toMatchObject({ direction: 'rtl', textAlign: 'right' });
  expect(styleOf(screen.getByRole('textbox', { name: 'الاسم' })).textAlign).toBe('left');
  expect(styleOf(screen.getByRole('textbox', { name: 'الإيميل' })).textAlign).toBe('left');
  fireEvent.change(empty, { target: { value: 'اجتماع' } });
  expect(onChangeText).toHaveBeenCalledWith('اجتماع');
});

test('a mistake is told in words and replaces the hint', () => {
  const { update } = show(
    <TextField label="a" value="" hint="Any name" onChangeText={nothing} />,
    'ltr',
  );
  const description = () =>
    document.getElementById(screen.getByRole('textbox').getAttribute('aria-describedby') ?? '')
      ?.textContent;
  expect(description()).toBe('Any name');
  expect(screen.getByRole('textbox').getAttribute('aria-invalid')).toBe('false');
  update(
    <TextField label="a" value="" hint="Any name" error="Type a name" onChangeText={nothing} />,
  );
  expect(screen.queryByText('Any name')).toBeNull();
  expect(screen.getByRole('alert').textContent).toBe('Type a name');
  expect(description()).toBe('Type a name');
  expect(screen.getByRole('textbox').getAttribute('aria-invalid')).toBe('true');
  expect(styleOf(screen.getByRole('textbox')).borderTopColor).toBe('rgb(180, 35, 24)');
  expect(COLORS.light.danger).toBe('#b42318');
});

test('a click on the label goes to the field', () => {
  show(<TextField label="العنوان" value="" onChangeText={nothing} />);
  const label = screen.getByText('العنوان');
  fireEvent.mouseDown(label, { button: 0, buttons: 1 });
  fireEvent.mouseUp(label, { button: 0 });
  expect(document.activeElement).toBe(screen.getByRole('textbox'));
});

test('a text area leaves the side of each paragraph to the system, but not that of the placeholder', () => {
  const area = (value: string) => (
    <TextArea label="ملاحظة" placeholder="اكتب" value={value} onChangeText={nothing} />
  );
  const { unmount } = show(area(''));
  expect(styleOf(screen.getByRole('textbox')).textAlign).toBe('right');
  unmount();
  show(area('English\nعربي'));
  const typed = screen.getByRole('textbox');
  expect(typed.tagName).toBe('TEXTAREA');
  expect(typed.getAttribute('dir')).toBe('auto');
  // A browser would take the side of the first paragraph for all of them: each one finds its own.
  expect(typed.style.unicodeBidi).toBe('plaintext');
  expect(typed.style.textAlign).toBe('');
});

test('[F1.3-AC6] in the English interface, an Arabic paragraph of a text area starts on the right', () => {
  show(<TextArea label="Note" value={'Call him\nاتصل بحسن'} onChangeText={nothing} />, 'ltr');
  const typed = screen.getByRole('textbox');
  expect(typed.getAttribute('dir')).toBe('auto');
  expect(typed.style.unicodeBidi).toBe('plaintext');
});

test('a text area says where the caret is, in the offsets of its text', () => {
  const onSelectionChange = vi.fn();
  show(
    <TextArea
      label="ملاحظة"
      value="كلم @حسن"
      onChangeText={nothing}
      onSelectionChange={onSelectionChange}
    />,
  );
  const typed = screen.getByRole<HTMLTextAreaElement>('textbox');
  typed.setSelectionRange(5, 8);
  fireEvent.select(typed);
  expect(onSelectionChange).toHaveBeenLastCalledWith({ start: 5, end: 8 });
});
