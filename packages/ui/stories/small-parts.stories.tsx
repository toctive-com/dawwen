// SPDX-License-Identifier: AGPL-3.0-only
import type { ItemPriority, ItemStatus, WorkspaceIcon } from '@dawwen/core';
import {
  Avatar,
  Badge,
  Checkbox,
  Chip,
  EmptyState,
  Icon,
  INTERFACE_ICONS,
  type InterfaceIcon,
  PriorityIcon,
  ProgressRing,
  Skeleton,
  StatusButton,
  StatusIcon,
  Text,
  WORKSPACE_COLORS,
  WorkspaceColorPicker,
  WorkspaceIconPicker,
  WorkspacePill,
} from '../src/index.js';
import { WORKSPACE_ICONS } from '../src/icons/workspace-icons.js';
import { Column, Row } from './layout.js';
import { nothing, useTexts } from './texts.js';

export default { title: 'Small parts' };

const PRIORITIES: readonly ItemPriority[] = [1, 2, 3, 4];
/** The type asks for a new status here too. */
const STATUSES = Object.keys({
  inbox: true,
  todo: true,
  in_progress: true,
  waiting: true,
  done: true,
  cancelled: true,
  someday: true,
} satisfies Record<ItemStatus, true>) as ItemStatus[];
const BUSINESS_ICONS = Object.keys(WORKSPACE_ICONS) as WorkspaceIcon[];

export function LabelsAndPeople() {
  const texts = useTexts({
    ar: { late: 'متأخر', done: 'خلصت', important: 'مهم', remove: 'شيل suppliers' },
    en: { late: 'Late', done: 'Done', important: 'Important', remove: 'Remove suppliers' },
  });
  return (
    <Column>
      <Row>
        <Avatar name="حسن علي" />
        <Avatar name="Ahmed Samir" />
        <Avatar name="٢" />
      </Row>
      <Row>
        <Badge label="3" />
        <Badge label={texts.late} tone="warning" icon="triangle-alert" />
        <Badge label={texts.done} tone="success" icon="check" />
      </Row>
      <Row>
        <Chip label={texts.important} isSelected onPress={nothing} />
        <Chip label={texts.late} isSelected={false} onPress={nothing} />
        <Chip label="suppliers" isContent removeLabel={texts.remove} onRemove={nothing} />
      </Row>
    </Column>
  );
}

/** The values of an item: chips that open their choices, one that only shows, and the box that completes it. */
export function ItemValues() {
  const texts = useTexts({
    ar: {
      todo: 'لسه',
      urgent: 'عاجل',
      project: 'بدون مشروع',
      complete: 'إكمال «اطلب offer»',
      reopen: 'فتح «اطلب offer» تاني',
    },
    en: {
      todo: 'To do',
      urgent: 'Urgent',
      project: 'No project',
      complete: 'Complete “Ask for an offer”',
      reopen: 'Reopen “Ask for an offer”',
    },
  });
  return (
    <Column>
      <Row>
        <Checkbox label={texts.complete} isChecked={false} onPress={nothing} />
        <Checkbox label={texts.reopen} isChecked onPress={nothing} />
      </Row>
      <Row>
        <Chip
          label={texts.todo}
          leading={<StatusIcon status="todo" label={null} size={16} />}
          opens={false}
          onPress={nothing}
        />
        <Chip
          label={texts.urgent}
          leading={<PriorityIcon priority={1} label={null} size={16} />}
          opens={false}
          onPress={nothing}
        />
        <Chip label={texts.project} icon="briefcase" isStatic />
      </Row>
      <Row>
        <Chip
          label={texts.todo}
          leading={<StatusIcon status="todo" label={null} size={16} />}
          opens={false}
          onPress={nothing}
          isSmall
        />
        <Chip label="suppliers, tax" isContent opens={false} onPress={nothing} isSmall />
      </Row>
    </Column>
  );
}

export function States() {
  const texts = useTexts({
    ar: { synced: 'متزامن', offline: 'غير متصل · 3 تعديلات مستنية', error: 'مشكلة في المزامنة' },
    en: { synced: 'Synced', offline: 'Offline · 3 changes waiting', error: 'Sync problem' },
  });
  return (
    <Column>
      <Row>
        <StatusButton label={texts.synced} icon="cloud-check" tone="success" onPress={nothing} />
      </Row>
      <Row>
        <StatusButton label={texts.offline} icon="cloud-off" onPress={nothing} />
      </Row>
      <Row>
        <StatusButton label={texts.error} icon="cloud-alert" tone="danger" onPress={nothing} />
      </Row>
    </Column>
  );
}

export function Workspaces() {
  const name = useTexts({ ar: 'مطعم النور', en: 'Toy shop' });
  const colors = Object.keys(WORKSPACE_COLORS.light) as (keyof typeof WORKSPACE_COLORS.light)[];
  return (
    <Column>
      <Row>
        {colors.map((color, index) => (
          <WorkspacePill
            key={color}
            workspace={{ name, color, icon: BUSINESS_ICONS[index] ?? 'store' }}
          />
        ))}
      </Row>
    </Column>
  );
}

/** The pickers of the workspace sheet (F4.1), with a colour and an icon chosen. */
export function WorkspaceLook() {
  const texts = useTexts({
    ar: { color: 'اللون', icon: 'الأيقونة' },
    en: { color: 'Colour', icon: 'Icon' },
  });
  return (
    <Column>
      <WorkspaceColorPicker
        label={texts.color}
        value="teal"
        onChange={nothing}
        colorLabel={(color) => color}
      />
      <WorkspaceIconPicker
        label={texts.icon}
        value="coffee"
        color="teal"
        onChange={nothing}
        iconLabel={(icon) => icon}
      />
    </Column>
  );
}

export function TaskIcons() {
  const texts = useTexts({
    ar: {
      priorities: { 1: 'عاجل جداً', 2: 'مهم', 3: 'عادي', 4: 'منخفض' },
      progress: 'خلصت النهارده',
    },
    en: { priorities: { 1: 'Urgent', 2: 'High', 3: 'Normal', 4: 'Low' }, progress: 'Done today' },
  });
  return (
    <Column>
      <Row>
        {PRIORITIES.map((priority) => (
          <PriorityIcon key={priority} priority={priority} label={texts.priorities[priority]} />
        ))}
      </Row>
      <Row>
        {STATUSES.map((status) => (
          <StatusIcon key={status} status={status} label={status} />
        ))}
      </Row>
      <Row>
        {[0, 0.3, 1].map((value) => (
          <ProgressRing key={value} value={value} label={texts.progress}>
            <Text variant="caption">{value * 10}</Text>
          </ProgressRing>
        ))}
      </Row>
    </Column>
  );
}

export const Icons = () => (
  <Column>
    <Row>
      {(Object.keys(INTERFACE_ICONS) as InterfaceIcon[]).map((icon) => (
        <Icon key={icon} name={icon} />
      ))}
    </Row>
    <Row>
      {BUSINESS_ICONS.map((icon) => (
        <Icon key={icon} name={icon} size={24} />
      ))}
    </Row>
  </Column>
);

export function Nothing() {
  const texts = useTexts({
    ar: { title: 'مفيش ملاحظات لسه', hint: 'سجّل أول ملاحظة بصوتك.', record: 'سجّل' },
    en: { title: 'No notes yet', hint: 'Record the first one with your voice.', record: 'Record' },
  });
  return (
    <Column>
      <Skeleton width="60%" />
      <EmptyState
        icon="mic"
        title={texts.title}
        message={texts.hint}
        action={{ label: texts.record, onPress: nothing }}
      />
    </Column>
  );
}
