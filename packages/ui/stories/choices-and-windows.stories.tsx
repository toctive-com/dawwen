// SPDX-License-Identifier: AGPL-3.0-only
import {
  Button,
  Dialog,
  Menu,
  SegmentedControl,
  Sheet,
  Tabs,
  Text,
  TextField,
  useToast,
} from '../src/index.js';
import { useEffect, useState } from 'react';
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
