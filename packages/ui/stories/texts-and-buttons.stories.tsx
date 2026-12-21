// SPDX-License-Identifier: AGPL-3.0-only
import { Bidi, Button, IconButton, Text } from '../src/index.js';
import { Column, Row } from './layout.js';
import { NOTES, nothing, useTexts } from './texts.js';

export default { title: 'Texts and buttons' };

const VARIANTS = ['display', 'title', 'heading', 'body', 'label', 'caption'] as const;

export function Texts() {
  const texts = useTexts({
    ar: { sample: 'خطط يومك بصوتك', at: 'الميعاد مع', time: 'الساعة' },
    en: { sample: 'Plan your day with your voice', at: 'The meeting with', time: 'at' },
  });
  return (
    <Column>
      {VARIANTS.map((variant) => (
        <Text key={variant} variant={variant}>
          {texts.sample}
        </Text>
      ))}
      <Text color="muted">
        {texts.at} <Bidi>أحمد</Bidi> {texts.time} <Bidi>3:30</Bidi>
      </Text>
      {NOTES.map((note) => (
        <Text key={note} isContent>
          {note}
        </Text>
      ))}
    </Column>
  );
}

export function Buttons() {
  const texts = useTexts({
    ar: {
      save: 'احفظ',
      cancel: 'إلغاء',
      remove: 'احذف التسجيل',
      more: 'تفاصيل أكتر',
      back: 'رجوع',
    },
    en: {
      save: 'Save',
      cancel: 'Cancel',
      remove: 'Delete recording',
      more: 'More details',
      back: 'Back',
    },
  });
  return (
    <Column>
      <Row>
        <Button label={texts.save} icon="check" onPress={nothing} />
        <Button label={texts.cancel} kind="secondary" onPress={nothing} />
        <Button label={texts.remove} kind="danger" icon="trash-2" onPress={nothing} />
        <Button label={texts.more} kind="quiet" onPress={nothing} />
      </Row>
      <Row>
        <Button label={texts.save} isDisabled onPress={nothing} />
        <Button label={texts.cancel} kind="secondary" isDisabled onPress={nothing} />
        <IconButton icon="arrow-left" label={texts.back} onPress={nothing} />
        <IconButton icon="ellipsis" label={texts.more} onPress={nothing} />
      </Row>
    </Column>
  );
}
