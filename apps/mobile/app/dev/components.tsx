// SPDX-License-Identifier: AGPL-3.0-only
// Shows the components in both directions. Open /dev/components in a development build; see docs/design-system.md.
import { itemPrioritySchema, itemStatusSchema, workspaceIconSchema } from '@dawwen/core';
import { createFormat, type Day, type Direction, type WallTime } from '@dawwen/i18n';
import {
  Avatar,
  Badge,
  Button,
  Chip,
  DateTimePicker,
  Dialog,
  DirectionProvider,
  directionProps,
  EmptyState,
  HorizontalList,
  Icon,
  IconButton,
  INTERFACE_ICONS,
  type InterfaceIcon,
  ListItem,
  Menu,
  PriorityIcon,
  ProgressRing,
  SegmentedControl,
  StatusIcon,
  Tabs,
  WorkspacePill,
  Sheet,
  Skeleton,
  SPACING,
  Text,
  TextArea,
  TextField,
  useToast,
} from '@dawwen/ui';
import { Redirect } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

const SAMPLE = {
  rtl: {
    heading: 'المكونات',
    close: 'اقفل',
    openDialog: 'افتح سؤال',
    openSheet: 'افتح ورقة',
    toast: 'اعرض رسالة',
    saved: 'اتسجّل',
    question: 'تحذف التسجيل؟',
    warning: 'مش هيرجع تاني.',
    details: 'التفاصيل',
    late: 'متأخر',
    done: 'خلصت',
    important: 'مهم',
    removeTag: 'شيل suppliers',
    empty: 'مفيش ملاحظات لسه',
    emptyHint: 'سجّل أول ملاحظة بصوتك.',
    save: 'احفظ',
    cancel: 'إلغاء',
    remove: 'احذف التسجيل',
    more: 'تفاصيل أكتر',
    back: 'رجوع',
    name: 'العنوان',
    placeholder: 'اكتب هنا',
    hint: 'كلمتين كفاية',
    note: 'ملاحظة',
    email: 'الإيميل',
    error: 'الإيميل ناقص @',
    view: 'العرض',
    day: 'اليوم',
    week: 'الأسبوع',
    month: 'الشهر',
    note1: 'التفاصيل',
    history: 'السجل',
    progress: 'خلصت النهارده',
    priorities: ['عاجل جداً', 'مهم', 'عادي', 'منخفض'],
  },
  ltr: {
    heading: 'Components',
    close: 'Close',
    openDialog: 'Open a question',
    openSheet: 'Open a sheet',
    toast: 'Show a message',
    saved: 'Saved',
    question: 'Delete the recording?',
    warning: 'It will not come back.',
    details: 'Details',
    late: 'Late',
    done: 'Done',
    important: 'Important',
    removeTag: 'Remove suppliers',
    empty: 'No notes yet',
    emptyHint: 'Record the first one with your voice.',
    save: 'Save',
    cancel: 'Cancel',
    remove: 'Delete recording',
    more: 'More details',
    back: 'Back',
    name: 'Title',
    placeholder: 'Type here',
    hint: 'Two words are enough',
    note: 'Note',
    email: 'Email',
    error: 'The email has no @',
    view: 'View',
    day: 'Day',
    week: 'Week',
    month: 'Month',
    note1: 'Details',
    history: 'History',
    progress: 'Done today',
    priorities: ['Urgent', 'High', 'Normal', 'Low'],
  },
};
const TAG = 'suppliers';
const CONTENT = [
  'كلّم المورد بكرة الصبح',
  'Call the supplier tomorrow',
  'عندي meeting مع Ahmed 3:30',
];

export default function ComponentsScreen() {
  if (!__DEV__) return <Redirect href="/" />;
  return (
    <ScrollView testID="components">
      <Components direction="rtl" />
      <Components direction="ltr" />
    </ScrollView>
  );
}

function Components({ direction }: { direction: Direction }) {
  const texts = SAMPLE[direction];
  const [name, setName] = useState('');
  const [note, setNote] = useState(CONTENT.join('\n'));
  const [email, setEmail] = useState('ahmed');
  const [isBusy, setBusy] = useState(false);
  const root = directionProps(direction);
  return (
    <DirectionProvider direction={direction}>
      <View {...root} style={[styles.part, root.style]}>
        <Text variant="title" isHeading>
          {texts.heading}
        </Text>
        {CONTENT.map((text) => (
          <Text key={text} isContent>
            {text}
          </Text>
        ))}
        <View style={styles.row}>
          <Button
            label={texts.save}
            icon="check"
            isBusy={isBusy}
            onPress={() => {
              setBusy(true);
            }}
          />
          <Button
            label={texts.cancel}
            kind="secondary"
            onPress={() => {
              setBusy(false);
            }}
          />
          <Button label={texts.remove} kind="danger" icon="trash-2" onPress={nothing} />
          <Button label={texts.more} kind="quiet" onPress={nothing} />
          <Button label={texts.save} isDisabled onPress={nothing} />
          <IconButton icon="arrow-left" label={texts.back} onPress={nothing} />
        </View>
        <TextField
          label={texts.name}
          value={name}
          placeholder={texts.placeholder}
          hint={texts.hint}
          onChangeText={setName}
        />
        <TextArea label={texts.note} value={note} onChangeText={setNote} />
        <TextField
          label={texts.email}
          value={email}
          direction="ltr"
          inputMode="email"
          error={email.includes('@') ? undefined : texts.error}
          onChangeText={setEmail}
        />
        <Parts direction={direction} />
        <Choices direction={direction} />
        <Dates direction={direction} />
        <View style={styles.row}>
          {(Object.keys(INTERFACE_ICONS) as InterfaceIcon[]).map((icon) => (
            <Icon key={icon} name={icon} />
          ))}
        </View>
        <View style={styles.row}>
          {workspaceIconSchema.options.map((icon) => (
            <Icon key={icon} name={icon} size={24} />
          ))}
        </View>
      </View>
    </DirectionProvider>
  );
}

function Parts({ direction }: { direction: Direction }) {
  const texts = SAMPLE[direction];
  const toast = useToast();
  const [open, setOpen] = useState<'dialog' | 'sheet'>();
  const [isImportant, setImportant] = useState(true);
  const close = () => {
    setOpen(undefined);
  };
  return (
    <>
      <View style={styles.row}>
        <Avatar name="حسن علي" />
        <Avatar name="Ahmed Samir" />
        <Avatar name="٢" />
        <Badge label="3" />
        <Badge label={texts.late} tone="warning" icon="triangle-alert" />
        <Badge label={texts.done} tone="success" icon="check" />
      </View>
      <View style={styles.row}>
        <Chip
          label={texts.important}
          isSelected={isImportant}
          onPress={() => {
            setImportant(!isImportant);
          }}
        />
        <Chip label={TAG} isContent removeLabel={texts.removeTag} onRemove={nothing} />
      </View>
      <View style={styles.row}>
        <Button
          label={texts.openDialog}
          kind="secondary"
          onPress={() => {
            setOpen('dialog');
          }}
        />
        <Button
          label={texts.openSheet}
          kind="secondary"
          onPress={() => {
            setOpen('sheet');
          }}
        />
        <Button
          label={texts.toast}
          kind="secondary"
          onPress={() => {
            toast.show({
              message: texts.saved,
              tone: 'success',
              actions: [{ label: texts.remove, onPress: nothing }],
            });
          }}
        />
      </View>
      <Dialog
        isOpen={open === 'dialog'}
        onClose={close}
        title={texts.question}
        message={texts.warning}
        actions={[
          { label: texts.cancel, kind: 'secondary', onPress: close },
          { label: texts.remove, kind: 'danger', onPress: close },
        ]}
      />
      <Sheet
        isOpen={open === 'sheet'}
        onClose={close}
        title={texts.details}
        closeLabel={texts.close}
        footer={<Button label={texts.save} onPress={close} />}
      >
        {CONTENT.map((text) => (
          <Text key={text} isContent>
            {text}
          </Text>
        ))}
        <TextField label={texts.name} value="" onChangeText={nothing} />
      </Sheet>
      <HorizontalList>
        {[texts.important, texts.late, texts.done, ...CONTENT].map((label) => (
          <Chip key={label} label={label} isContent isSelected={false} onPress={nothing} />
        ))}
      </HorizontalList>
      <View>
        {CONTENT.map((text) => (
          <ListItem
            key={text}
            title={text}
            subtitle={texts.late}
            leading={<Avatar name={text} />}
            trailing={<IconButton icon="ellipsis" label={texts.more} onPress={nothing} />}
            onPress={() => {
              toast.show({ message: text });
            }}
            startAction={{
              label: texts.done,
              icon: 'check',
              tone: 'success',
              onAction: () => {
                toast.show({ message: texts.done, tone: 'success' });
              },
            }}
            endAction={{
              label: texts.remove,
              icon: 'trash-2',
              tone: 'danger',
              onAction: () => {
                setOpen('dialog');
              },
            }}
          />
        ))}
      </View>
      <Skeleton width="60%" />
      <EmptyState
        icon="mic"
        title={texts.empty}
        message={texts.emptyHint}
        action={{ label: texts.save, onPress: nothing }}
      />
    </>
  );
}

function Choices({ direction }: { direction: Direction }) {
  const texts = SAMPLE[direction];
  const toast = useToast();
  const [view, setView] = useState<'day' | 'week' | 'month'>('day');
  const [tab, setTab] = useState<'details' | 'history'>('details');
  const [isAsking, setAsking] = useState(false);
  const close = () => {
    setAsking(false);
  };
  const menu = (
    <Menu
      label={texts.more}
      items={[
        {
          label: texts.done,
          icon: 'check',
          onPress: () => {
            toast.show({ message: texts.done, tone: 'success' });
          },
        },
        { label: texts.back, icon: 'undo-2', isDisabled: true, onPress: nothing },
        {
          label: texts.remove,
          icon: 'trash-2',
          isDanger: true,
          onPress: () => {
            setAsking(true);
          },
        },
      ]}
    />
  );
  return (
    <>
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
      <View>
        <Tabs
          label={texts.details}
          tabs={[
            { value: 'details', label: texts.note1 },
            { value: 'history', label: texts.history },
          ]}
          value={tab}
          onChange={setTab}
        >
          <Text>{tab === 'details' ? texts.hint : texts.empty}</Text>
        </Tabs>
      </View>
      <View style={[styles.row, styles.apart]}>
        {menu}
        <View style={styles.row}>
          <WorkspacePill workspace={{ name: 'مطعم النور', color: 'orange', icon: 'utensils' }} />
          <WorkspacePill workspace={{ name: 'Toy shop', color: 'violet', icon: 'store' }} />
        </View>
        {menu}
      </View>
      <View style={styles.row}>
        {[...itemPrioritySchema.values].map((priority) => (
          <PriorityIcon
            key={priority}
            priority={priority}
            label={texts.priorities[priority - 1] ?? null}
          />
        ))}
        {itemStatusSchema.options.map((status) => (
          <StatusIcon key={status} status={status} label={status} />
        ))}
      </View>
      <View style={styles.row}>
        {[0, 0.3, 1].map((value) => (
          <ProgressRing key={value} value={value} label={texts.progress}>
            <Text variant="caption">{value * 10}</Text>
          </ProgressRing>
        ))}
      </View>
      <Dialog
        isOpen={isAsking}
        onClose={close}
        title={texts.question}
        actions={[{ label: texts.cancel, kind: 'secondary', onPress: close }]}
      />
    </>
  );
}

const DATE_TEXTS = {
  rtl: {
    label: 'ميعاد التسليم',
    labels: {
      previousMonth: 'الشهر اللي فات',
      nextMonth: 'الشهر الجاي',
      dayOff: 'يوم أجازة',
      today: 'النهارده',
    },
    timeLabels: { hour: 'الساعة', minute: 'الدقايق', dayPeriod: 'الصبح ولا بالليل' },
  },
  ltr: {
    label: 'Due date',
    labels: {
      previousMonth: 'Previous month',
      nextMonth: 'Next month',
      dayOff: 'Day off',
      today: 'Today',
    },
    timeLabels: { hour: 'Hour', minute: 'Minutes', dayPeriod: 'AM or PM' },
  },
};

/** A fixed month with Friday and Saturday off, as in the gallery. */
function Dates({ direction }: { direction: Direction }) {
  const texts = DATE_TEXTS[direction];
  const locale = direction === 'rtl' ? 'ar' : 'en';
  const format = useMemo(() => createFormat({ locale, timeZone: 'Africa/Cairo' }), [locale]);
  const [day, setDay] = useState<Day>('2026-12-20');
  const [time, setTime] = useState<WallTime>('15:30');
  return (
    <DateTimePicker
      label={texts.label}
      format={format}
      labels={texts.labels}
      day={day}
      onChangeDay={setDay}
      today="2026-12-18"
      weekendDays={[5, 6]}
      time={time}
      onChangeTime={setTime}
      timeLabels={texts.timeLabels}
    />
  );
}

const nothing = () => undefined;

const styles = StyleSheet.create({
  part: { padding: SPACING.lg, gap: SPACING.lg },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  apart: { justifyContent: 'space-between' },
});
