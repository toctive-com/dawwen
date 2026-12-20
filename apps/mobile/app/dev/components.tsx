// SPDX-License-Identifier: AGPL-3.0-only
// Shows the components in both directions. Open /dev/components in a development build; see docs/design-system.md.
import { workspaceIconSchema } from '@dawwen/core';
import type { Direction } from '@dawwen/i18n';
import {
  Button,
  DirectionProvider,
  Icon,
  IconButton,
  INTERFACE_ICONS,
  type InterfaceIcon,
  SPACING,
  Text,
  TextArea,
  TextField,
} from '@dawwen/ui';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

const SAMPLE = {
  rtl: {
    heading: 'المكونات',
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
  },
  ltr: {
    heading: 'Components',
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
  },
};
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
  return (
    <DirectionProvider direction={direction}>
      <View style={[styles.part, { direction }]}>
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

const nothing = () => undefined;

const styles = StyleSheet.create({
  part: { padding: SPACING.lg, gap: SPACING.lg },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
});
