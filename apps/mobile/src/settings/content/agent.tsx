// SPDX-License-Identifier: AGPL-3.0-only
// Assistant (E0 F0.9 «المساعد»): how «دوّن» addresses the owner (T0.9-15). The reply voice and its speed (E3 F3.3,
// T3.3-06) join this section as their own part.
import { SPACING } from '@dawwen/ui';
import { StyleSheet, View } from 'react-native';
import { AgentAddress } from './agent-address';

export function AgentSection() {
  return (
    <View style={styles.section}>
      <AgentAddress />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', alignItems: 'flex-start', gap: SPACING.xl },
});
