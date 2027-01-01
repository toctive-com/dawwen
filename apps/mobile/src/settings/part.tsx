// SPDX-License-Identifier: AGPL-3.0-only
// What the sections of Settings share: a part with its heading, and the write of one `settings.update` patch.
import { updateSettings } from '@dawwen/core/settings';
import { useSyncClient } from '@dawwen/sync/client';
import { SPACING, Text, useToast } from '@dawwen/ui';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { z } from 'zod';
import { useI18n } from '../i18n';
import { refusalText } from './refusal';

/** One part of a section: a heading screen readers can jump to, and what it holds. */
export function Part({
  title,
  children,
  testID,
}: {
  title: string;
  children: ReactNode;
  testID: string;
}) {
  return (
    <View style={styles.part} testID={testID}>
      <Text variant="heading" isHeading>
        {title}
      </Text>
      {children}
    </View>
  );
}

export type SettingsPatch = z.input<(typeof updateSettings)['args']>;

/** Writes one patch of `settings.update`, offline like every setting; a failure says so and resolves false. */
export function useSettingsWrite() {
  const client = useSyncClient();
  const toast = useToast();
  const i18n = useI18n();
  return async (args: SettingsPatch): Promise<boolean> => {
    if (!client) return false;
    try {
      await client.write(updateSettings, args);
      return true;
    } catch (failure) {
      toast.show({ message: refusalText(i18n, failure), tone: 'danger' });
      return false;
    }
  };
}

const styles = StyleSheet.create({
  part: { alignSelf: 'stretch', gap: SPACING.md },
});
