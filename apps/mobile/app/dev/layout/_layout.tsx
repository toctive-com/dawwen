// SPDX-License-Identifier: AGPL-3.0-only
// To look at the layouts: turn the device, or change the size of the window.
import {
  ListDetail,
  ListItem,
  Text,
  useNavigationPlace,
  useTheme,
  useWindowClass,
} from '@dawwen/ui';
import { Redirect, Stack, useRouter, useSegments } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// A link to a note has the list behind it.
export const unstable_settings = { anchor: 'index' };

const NOTES = Array.from({ length: 30 }, (_, index) => String(index + 1));
const noteTitle = (note: string) => `ملاحظة ${note}`;

export default function LayoutScreen() {
  if (!__DEV__) return <Redirect href="/" />;
  return <Layout />;
}

function Layout() {
  const router = useRouter();
  const { colors } = useTheme();
  // Not from the parameters: after `dismissTo` the list still has the parameter of the note.
  const isChosen = useSegments().at(-1) === '[note]';
  return (
    <SafeAreaView style={styles.page}>
      <Text variant="caption" testID="class">{`${useWindowClass()} ${useNavigationPlace()}`}</Text>
      <ListDetail
        isChosen={isChosen}
        list={
          <ScrollView>
            {NOTES.map((id) => (
              <ListItem
                key={id}
                title={noteTitle(id)}
                onPress={() => {
                  // One step back leads to the list, also after looking at many notes.
                  const route = { pathname: '/dev/layout/[note]', params: { note: id } } as const;
                  if (isChosen) router.replace(route);
                  else router.push(route);
                }}
              />
            ))}
          </ScrollView>
        }
        detail={
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.background },
            }}
          />
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ page: { flex: 1 } });
