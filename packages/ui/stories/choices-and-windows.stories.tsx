// SPDX-License-Identifier: AGPL-3.0-only
import {
  type Anchor,
  Avatar,
  Button,
  Chip,
  ChoiceCards,
  Dialog,
  Menu,
  MenuPanel,
  SegmentedControl,
  Sheet,
  Tabs,
  Text,
  TextField,
  useToast,
} from '../src/index.js';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Column } from './layout.js';
import { NOTES, nothing, useTexts } from './texts.js';

export default { title: 'Choices and windows' };

const useWords = () =>
  useTexts({
    ar: {
      view: 'العرض',
      day: 'اليوم',
      week: 'الأسبوع',
      month: 'الشهر',
      details: 'التفاصيل',
      history: 'السجل',
      empty: 'مفيش ملاحظات لسه',
      more: 'تفاصيل أكتر',
      done: 'خلصت',
      undo: 'رجّعها',
      question: 'تحذف التسجيل؟',
      warning: 'مش هيرجع تاني.',
      cancel: 'إلغاء',
      remove: 'احذف التسجيل',
      close: 'اقفل',
      save: 'احفظ',
      name: 'العنوان',
      saved: 'اتسجّل',
      stays: 'مين اللي يفضل',
      staff: 'موظف',
      supplier: 'مورّد',
      phone: 'رقم التليفون',
      none: 'فاضي',
    },
    en: {
      view: 'View',
      day: 'Day',
      week: 'Week',
      month: 'Month',
      details: 'Details',
      history: 'History',
      empty: 'No notes yet',
      more: 'More details',
      done: 'Done',
      undo: 'Bring it back',
      question: 'Delete the recording?',
      warning: 'It will not come back.',
      cancel: 'Cancel',
      remove: 'Delete recording',
      close: 'Close',
      save: 'Save',
      name: 'Title',
      saved: 'Saved',
      stays: 'Who stays',
      staff: 'Staff',
      supplier: 'Supplier',
      phone: 'Phone number',
      none: 'Empty',
    },
  });

export function Choices() {
  const texts = useWords();
  const [view, setView] = useState<'day' | 'week' | 'month'>('day');
  const [tab, setTab] = useState<'details' | 'history'>('details');
  return (
    <Column>
      <SegmentedControl
        label={texts.view}
        options={[
          { value: 'day', label: texts.day },
          { value: 'week', label: texts.week },
          { value: 'month', label: texts.month },
        ]}
        value={view}
        onChange={setView}
      />
      <Tabs
        label={texts.details}
        tabs={[
          { value: 'details', label: texts.details },
          { value: 'history', label: texts.history },
        ]}
        value={tab}
        onChange={setTab}
      >
        <Text>{tab === 'details' ? texts.warning : texts.empty}</Text>
      </Tabs>
    </Column>
  );
}

/** Two people of a merge side by side (F4.4 Behavior 6): who stays, and the value kept of a field where they differ. */
export function SideBySide() {
  const texts = useWords();
  const [stays, setStays] = useState<'a' | 'b'>('a');
  const [phone, setPhone] = useState<'a' | 'b'>('b');
  const person = (name: string, relationship: string) => (
    <>
      <Avatar name={name} size={48} />
      <Text variant="label" isContent>
        {name}
      </Text>
      <Text variant="caption" color="muted">
        {relationship}
      </Text>
    </>
  );
  return (
    <Column>
      <Text variant="label" color="muted">
        {texts.stays}
      </Text>
      <ChoiceCards
        label={texts.stays}
        value={stays}
        onChange={setStays}
        cards={[
          { value: 'a', label: 'حسن', children: person('حسن', texts.staff) },
          { value: 'b', label: 'حسن المخزن', children: person('حسن المخزن', texts.supplier) },
        ]}
      />
      <Text variant="label" color="muted">
        {texts.phone}
      </Text>
      <ChoiceCards
        label={texts.phone}
        value={phone}
        onChange={setPhone}
        cards={[
          {
            value: 'a',
            label: `${texts.phone}: ${texts.none}`,
            children: <Text color="muted">{texts.none}</Text>,
          },
          {
            value: 'b',
            label: `${texts.phone}: +201012345678`,
            children: <Text isContent>{'\u2066+201012345678\u2069'}</Text>,
          },
        ]}
      />
    </Column>
  );
}

export function OpenMenu() {
  const texts = useWords();
  return (
    <Column>
      <Menu
        label={texts.more}
        items={[
          { label: texts.done, icon: 'check', onPress: nothing },
          { label: texts.undo, icon: 'undo-2', isDisabled: true, onPress: nothing },
          { label: texts.remove, icon: 'trash-2', isDanger: true, onPress: nothing },
        ]}
      />
    </Column>
  );
}
/** The pictures show it open. */
OpenMenu.tags = ['press-first'];

/** A chip that opens its values in groups: the chosen one checked, and a group with nothing in it yet. */
export function OpenValueMenu() {
  const texts = useTexts({
    ar: {
      status: 'الحالة',
      todo: 'لسه',
      doing: 'شغال فيها',
      done: 'خلصت',
      tags: 'الوسوم',
      noTags: 'مفيش وسوم لسه',
    },
    en: {
      status: 'Status',
      todo: 'To do',
      doing: 'In progress',
      done: 'Done',
      tags: 'Tags',
      noTags: 'No tags yet',
    },
  });
  const chip = useRef<ComponentRef<typeof View>>(null);
  const [anchor, setAnchor] = useState<Anchor>();
  return (
    <Column>
      <View ref={chip} collapsable={false}>
        <Chip
          label={texts.todo}
          opens={anchor !== undefined}
          onPress={() => {
            chip.current?.measureInWindow((x, y, width, height) => {
              setAnchor({ x, y, width, height });
            });
          }}
        />
      </View>
      <MenuPanel
        isOpen={anchor !== undefined}
        onClose={() => {
          setAnchor(undefined);
        }}
        anchor={anchor}
        label={texts.status}
        groups={[
          {
            key: 'status',
            title: texts.status,
            choice: 'one',
            items: [
              { label: texts.todo, isChecked: true, onPress: nothing },
              { label: texts.doing, isChecked: false, onPress: nothing },
              { label: texts.done, isChecked: false, onPress: nothing },
            ],
          },
          { key: 'tags', title: texts.tags, choice: 'many', items: [], empty: texts.noTags },
        ]}
      />
    </Column>
  );
}
/** The pictures show it open. */
OpenValueMenu.tags = ['press-first'];

export function Question() {
  const texts = useWords();
  const [isOpen, setOpen] = useState(true);
  const close = () => {
    setOpen(false);
  };
  return (
    <Column>
      <Button
        label={texts.question}
        onPress={() => {
          setOpen(true);
        }}
      />
      <Dialog
        isOpen={isOpen}
        onClose={close}
        title={texts.question}
        message={texts.warning}
        actions={[
          { label: texts.cancel, kind: 'secondary', onPress: close },
          { label: texts.remove, kind: 'danger', onPress: close },
        ]}
      />
    </Column>
  );
}
Question.tags = ['all-widths'];

export function OpenSheet() {
  const texts = useWords();
  const [isOpen, setOpen] = useState(true);
  const close = () => {
    setOpen(false);
  };
  return (
    <Column>
      <Button
        label={texts.details}
        onPress={() => {
          setOpen(true);
        }}
      />
      <Sheet
        isOpen={isOpen}
        onClose={close}
        title={texts.details}
        closeLabel={texts.close}
        footer={<Button label={texts.save} onPress={close} />}
      >
        {NOTES.map((note) => (
          <Text key={note} isContent>
            {note}
          </Text>
        ))}
        <TextField label={texts.name} value="" onChangeText={nothing} />
      </Sheet>
    </Column>
  );
}
OpenSheet.tags = ['all-widths'];

export function Toast() {
  const texts = useWords();
  const { show } = useToast();
  const message = {
    message: texts.saved,
    tone: 'success' as const,
    actions: [{ label: texts.remove, onPress: nothing }],
  };
  useEffect(() => {
    show(message);
    // Once; the button shows it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Column>
      <Button
        label={texts.saved}
        onPress={() => {
          show(message);
        }}
      />
    </Column>
  );
}
