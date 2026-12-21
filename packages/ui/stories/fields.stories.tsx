// SPDX-License-Identifier: AGPL-3.0-only
import { TextArea, TextField } from '../src/index.js';
import { useState } from 'react';
import { Column } from './layout.js';
import { NOTES, nothing, useTexts } from './texts.js';

export default { title: 'Fields' };

export function Fields() {
  const texts = useTexts({
    ar: {
      name: 'العنوان',
      placeholder: 'اكتب هنا',
      hint: 'كلمتين كفاية',
      email: 'الإيميل',
      error: 'الإيميل ناقص @',
      note: 'ملاحظة',
    },
    en: {
      name: 'Title',
      placeholder: 'Type here',
      hint: 'Two words are enough',
      email: 'Email',
      error: 'The email has no @',
      note: 'Note',
    },
  });
  const [title, setTitle] = useState('');
  const [note, setNote] = useState(NOTES.join('\n'));
  return (
    <Column>
      <TextField
        label={texts.name}
        value={title}
        placeholder={texts.placeholder}
        hint={texts.hint}
        onChangeText={setTitle}
      />
      <TextField label={texts.name} value={NOTES[1]} onChangeText={nothing} />
      <TextField
        label={texts.email}
        value="ahmed"
        direction="ltr"
        error={texts.error}
        onChangeText={nothing}
      />
      <TextField label={texts.name} value={NOTES[0]} isDisabled onChangeText={nothing} />
      <TextArea label={texts.note} value={note} onChangeText={setNote} />
    </Column>
  );
}
