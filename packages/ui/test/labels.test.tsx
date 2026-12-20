// SPDX-License-Identifier: AGPL-3.0-only
// What screen readers say is not optional. The type check of this folder fails when one of these has no error.
import { expect, test } from 'vitest';
import {
  Avatar,
  Chip,
  IconButton,
  Menu,
  PriorityIcon,
  ProgressRing,
  SegmentedControl,
  Sheet,
  StatusIcon,
  Tabs,
  TextField,
} from '../src/index.js';

const nothing = () => undefined;
const items = [{ label: 'Edit', onPress: nothing }] as const;

test('a component without its label does not compile', () => {
  const withoutLabel = [
    // @ts-expect-error -- label
    <IconButton key="1" icon="x" onPress={nothing} />,
    // @ts-expect-error -- label
    <TextField key="2" value="" onChangeText={nothing} />,
    // @ts-expect-error -- label
    <Menu key="3" items={items} />,
    // @ts-expect-error -- label
    <ProgressRing key="4" value={1} />,
    // @ts-expect-error -- label
    <PriorityIcon key="5" priority={1} />,
    // @ts-expect-error -- label
    <StatusIcon key="6" status="done" />,
    // @ts-expect-error -- label
    <SegmentedControl key="7" options={[]} value="a" onChange={nothing} />,
    // @ts-expect-error -- label
    <Tabs key="8" tabs={[]} value="a" onChange={nothing} children={null} />,
    // @ts-expect-error -- removeLabel
    <Chip key="9" label="suppliers" onRemove={nothing} />,
    // @ts-expect-error -- closeLabel
    <Sheet key="10" isOpen title="Details" onClose={nothing} children={null} />,
    // @ts-expect-error -- name
    <Avatar key="11" />,
  ];
  expect(withoutLabel).toHaveLength(11);
});
