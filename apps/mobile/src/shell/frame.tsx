// SPDX-License-Identifier: AGPL-3.0-only
// The frame of a signed-in user (E4 F4.7 Behavior 1): the tabs of D-063 at the bottom of a phone, or the sidebar at the
// start of a wide window, both made from the route registry. Each tab keeps its own stack while another one is shown.
// The navigation rail of medium windows is T4.7-18; until then they keep the tab bar.
import {
  type Destination,
  resolveRoute,
  sidebarOf,
  sidebarRowOf,
  type SidebarSection,
  tabsOf,
} from '@dawwen/core';
import type { MessageKey } from '@dawwen/i18n';
import {
  type NavigationEntry,
  NavigationBar,
  Sidebar,
  type SidebarSection as SidebarPart,
  useWindowClass,
} from '@dawwen/ui';
import { type Href, router, usePathname } from 'expo-router';
import { TabSlot, useTabTrigger, useTabsWithTriggers } from 'expo-router/ui';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useI18n } from '../i18n';
import { StorageNotice } from '../storage-notice';
import { destinations, iconOf, keyOf, TAB_SCREENS } from './destinations';
import { ShellHeader } from './header';

const SECTION_TITLES: Partial<Record<SidebarSection, MessageKey>> = {
  plan: 'shell.group_plan',
  reflect: 'shell.group_reflect',
  system: 'shell.group_system',
};

type ScreenTrigger = Parameters<typeof useTabsWithTriggers>[0]['triggers'][number];

const screenOf = (destination: Destination): string => {
  const screen = TAB_SCREENS[destination.id];
  if (!screen) throw new Error(`No screen in app/(tabs) for the tab ${destination.id}`);
  return screen;
};

export function ShellFrame() {
  const triggers = useMemo(
    () =>
      tabsOf(destinations()).map((destination): ScreenTrigger => ({
        type: 'internal',
        name: screenOf(destination),
        href: destination.route as Href,
      })),
    [],
  );
  // Android Back from the root of a tab goes to Today, and from Today it leaves the app (Behavior 2).
  const { NavigationContent } = useTabsWithTriggers({ triggers, backBehavior: 'initialRoute' });
  return (
    <NavigationContent>
      <Frame />
    </NavigationContent>
  );
}

function Frame() {
  const isWide = useWindowClass() === 'expanded';
  return (
    <SafeAreaView edges={isWide ? [] : ['top']} style={styles.frame}>
      <View style={styles.row}>
        {isWide && <ShellSidebar />}
        <View style={styles.main}>
          <ShellHeader hasSearch={!isWide} />
          <StorageNotice />
          <TabSlot />
        </View>
      </View>
      {!isWide && <ShellTabBar />}
    </SafeAreaView>
  );
}

/** Pressing the tab that is shown goes back to its root; another tab opens where it was left. */
function useTabEntries(): (destination: Destination) => NavigationEntry {
  const { t } = useI18n();
  const { switchTab, getTrigger } = useTabTrigger({ name: TAB_SCREENS['today'] ?? 'today' });
  return (destination) => {
    const name = screenOf(destination);
    const isSelected = Boolean(getTrigger(name)?.isFocused);
    return {
      key: destination.id,
      label: t(keyOf(destination.title_key)),
      icon: iconOf(destination),
      isSelected,
      onPress: () => {
        if (isSelected) router.dismissTo(destination.route);
        else switchTab(name, {});
      },
    };
  };
}

function ShellTabBar() {
  const { t } = useI18n();
  const entryOf = useTabEntries();
  return (
    <NavigationBar
      label={t('shell.navigation')}
      entries={tabsOf(destinations()).map(entryOf)}
      testID="tab-bar"
    />
  );
}

/** Rows in route-map order: the tabs, People, then the أنا groups; Settings at the bottom. */
function ShellSidebar() {
  const { t } = useI18n();
  const tabEntryOf = useTabEntries();
  const all = destinations();
  const current = resolveRoute(all, usePathname())?.destination.id;
  const lit = current === undefined ? undefined : sidebarRowOf(all, current);
  const entryOf = (destination: Destination): NavigationEntry => {
    // Lit by the path, so search or a person on top of a tab lights its own row.
    if (destination.phoneEntry.kind === 'tab') {
      return { ...tabEntryOf(destination), isSelected: destination.id === lit };
    }
    return {
      key: destination.id,
      label: t(keyOf(destination.title_key)),
      icon: iconOf(destination),
      isSelected: destination.id === lit,
      onPress: () => {
        router.navigate(destination.route);
      },
    };
  };
  const parts = sidebarOf(all);
  const sections: SidebarPart[] = parts
    .filter(({ section }) => section !== 'footer')
    .map(({ section, rows }) => {
      const title = SECTION_TITLES[section];
      return { key: section, ...(title && { title: t(title) }), entries: rows.map(entryOf) };
    });
  const footer = parts.find(({ section }) => section === 'footer')?.rows.map(entryOf) ?? [];
  return (
    <Sidebar label={t('shell.navigation')} sections={sections} footer={footer} testID="sidebar" />
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  row: { flex: 1, flexDirection: 'row' },
  main: { flex: 1 },
});
