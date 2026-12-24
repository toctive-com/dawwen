// SPDX-License-Identifier: AGPL-3.0-only
// The warning of F0.5 "Web specifics" for Safari, in a browser and on the desktop. Phones use storage-notice.native.tsx.
import { Button, SPACING, Text } from '@dawwen/ui';
import { isTauri } from '@tauri-apps/api/core';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from './i18n';

const KEY = 'dawwen.safari_storage_seen';

/**
 * Safari deletes all script-written storage of a site, IndexedDB and OPFS included, after 7 days of use without a visit
 * to it (WebKit's tracking prevention; checked 2026-12, docs/sync.md). A web app on the Home Screen or in the Dock has
 * its own count, and `navigator.storage.persist()` is not known to change the rule. Every browser of iOS uses the same
 * WebKit, so this asks Apple's engine, not Safari's name.
 */
export function needsSafariNotice(): boolean {
  if (typeof navigator === 'undefined' || navigator.vendor !== 'Apple Computer, Inc.') return false;
  if (isTauri()) return false;
  const installed =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  return !installed && !wasSeen();
}

function wasSeen(): boolean {
  try {
    return localStorage.getItem(KEY) === 'yes';
  } catch {
    return false;
  }
}

/** Shown until the user hides it. */
export function StorageNotice() {
  const { t } = useI18n();
  const [isShown, setShown] = useState(needsSafariNotice);
  if (!isShown) return null;
  return (
    <View style={styles.notice} testID="safari-storage">
      <Text>{t('app.safari_storage')}</Text>
      <Button
        kind="secondary"
        label={t('app.safari_storage_hide')}
        onPress={() => {
          try {
            localStorage.setItem(KEY, 'yes');
          } catch {
            // Then it comes back with the next page.
          }
          setShown(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { maxWidth: 480, gap: SPACING.sm, paddingHorizontal: SPACING.lg },
});
