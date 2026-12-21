// SPDX-License-Identifier: AGPL-3.0-only
import { Button, Pane, Text, TextField, useWindowClass } from '@dawwen/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

const BACK = 'رجوع';
const DRAFT = 'مسودة';
const TITLE = 'ملاحظة';

export default function Note() {
  const router = useRouter();
  const { note } = useLocalSearchParams<{ note: string }>();
  const [draft, setDraft] = useState('');
  return (
    <Pane>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {useWindowClass() === 'compact' && (
          <Button
            label={BACK}
            kind="secondary"
            onPress={() => {
              router.dismissTo('/dev/layout');
            }}
          />
        )}
        <Text variant="title" isHeading isContent>
          {`${TITLE} ${note}`}
        </Text>
        <TextField testID="draft" label={DRAFT} value={draft} onChangeText={setDraft} />
      </ScrollView>
    </Pane>
  );
}

const styles = StyleSheet.create({ content: { padding: 24, gap: 16 } });
