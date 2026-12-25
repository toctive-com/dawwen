// SPDX-License-Identifier: AGPL-3.0-only
// The check of the phone's database (src/sync/check.native.ts), without an account. The workflow that builds the phone
// app opens dawwen://dev/database on an emulator and a simulator (scripts/opens-on-*.sh). Not in production builds.
import { SPACING, Text } from '@dawwen/ui';
import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { checkDatabase } from '../../src/sync/check';
import { isTestBuild } from '../../src/variant';

export default function DatabaseScreen() {
  if (Platform.OS === 'web' || !isTestBuild()) return <Redirect href="/" />;
  return <DatabaseCheckResult />;
}

/** One line that a script reads; not for users, so not translated (like the other pages below /dev). */
function DatabaseCheckResult() {
  const insets = useSafeAreaInsets();
  const [result, setResult] = useState('database-check: running');
  useEffect(() => {
    checkDatabase().then(
      ({ powersync, sqlcipher }) =>
        setResult(`database-check: ok, powersync ${powersync}, sqlcipher ${sqlcipher}`),
      (error: unknown) =>
        setResult(
          `database-check: failed, ${error instanceof Error ? error.message : String(error)}`,
        ),
    );
  }, []);
  return (
    <View style={[styles.page, { paddingTop: insets.top + SPACING.lg }]}>
      <Text testID="database-check">{result}</Text>
    </View>
  );
}

const styles = StyleSheet.create({ page: { padding: SPACING.lg } });
