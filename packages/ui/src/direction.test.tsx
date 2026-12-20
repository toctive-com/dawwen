// SPDX-License-Identifier: AGPL-3.0-only
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import {
  Bidi,
  contentStyle,
  directionProps,
  DirectionProvider,
  MIRRORED_ICONS,
  mirrorStyle,
  sideOf,
  textAlignOf,
  towardsEnd,
  useDirection,
} from './index.js';

function Probe() {
  return <p>{useDirection()}</p>;
}

test('a component reads the direction of the interface', () => {
  const render = (direction: 'rtl' | 'ltr') =>
    renderToStaticMarkup(
      <DirectionProvider direction={direction}>
        <Probe />
      </DirectionProvider>,
    );
  expect(render('rtl')).toBe('<p>rtl</p>');
  expect(render('ltr')).toBe('<p>ltr</p>');
  expect(() => renderToStaticMarkup(<Probe />)).toThrow('needs a DirectionProvider');
});

test('start and end change their side, and so do movements', () => {
  expect(sideOf('start', 'ltr')).toBe('left');
  expect(sideOf('end', 'ltr')).toBe('right');
  expect(sideOf('start', 'rtl')).toBe('right');
  expect(sideOf('end', 'rtl')).toBe('left');
  expect([towardsEnd('ltr'), towardsEnd('rtl')]).toEqual([1, -1]);
});

test('a text of the user starts where its own language starts', () => {
  expect(contentStyle('Call the supplier about invoice 1500', 'rtl')).toEqual({
    writingDirection: 'ltr',
    textAlign: 'left',
  });
  expect(contentStyle('اتصل بالمورد', 'ltr')).toEqual({
    writingDirection: 'rtl',
    textAlign: 'right',
  });
  expect(contentStyle('1500', 'rtl')).toEqual({ writingDirection: 'rtl', textAlign: 'right' });
});

test('in a browser, the side of a text does not depend on what is around it', () => {
  expect([textAlignOf('ltr', 'rtl'), textAlignOf('rtl', 'rtl')]).toEqual(['left', 'right']);
});

test('a value inside a sentence is isolated', () => {
  const html = renderToStaticMarkup(
    <p>
      اجتماع مع <Bidi>Ahmed</Bidi>
    </p>,
  );
  expect(html).toBe('<p>اجتماع مع \u2068Ahmed\u2069</p>');
});

test('icons that point along the line turn around in Arabic, and no others', () => {
  for (const icon of MIRRORED_ICONS) {
    expect(mirrorStyle(icon, 'rtl')).toEqual({ transform: [{ scaleX: -1 }] });
    expect(mirrorStyle(icon, 'ltr')).toBeUndefined();
  }
  for (const icon of [
    ...['play', 'pause', 'skip-forward', 'rewind', 'audio-lines', 'mic', 'clock', 'history'],
    ...[
      'check',
      'list',
      'list-checks',
      'list-ordered',
      'search',
      'arrow-up',
      'github',
      'rotate-ccw',
    ],
  ]) {
    expect(mirrorStyle(icon, 'rtl')).toBeUndefined();
  }
});

test('a root in a browser has the attribute that places start and end', () => {
  expect(directionProps('rtl')).toEqual({ dir: 'rtl', style: { direction: 'rtl' } });
});
