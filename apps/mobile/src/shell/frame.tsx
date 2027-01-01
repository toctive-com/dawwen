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
import { type ReactNode, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useI18n } from '../i18n';
import { UnreadBadge } from '../notifications/unread';
import { TravelPrompt } from '../settings/travel-prompt';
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
    <FrameLayout isWide={isWide} sidebar={<TabsSidebar />} tabBar={<ShellTabBar />}>
      <TabSlot />
      {/* The unread count on the app icon or the title of the tab, while signed in (F4.3 Behavior 8). */}
      <UnreadBadge />
      {/* «إنت مسافر؟» when the device is in another zone than the owner's (F0.9 Language & region). */}
      <TravelPrompt />
    </FrameLayout>
  );
}

/**
 * A screen above the tabs, such as search: on a phone it covers them, as it opens from the header; on a wide window it
 * keeps the sidebar and the header, as search lives in the sidebar there (F4.7 Behavior 1).
 */
export function AboveTabsFrame({ children }: { children: ReactNode }) {
  const isWide = useWindowClass() === 'expanded';
  if (!isWide) return children;
  return (
    <FrameLayout isWide sidebar={<ShellSidebar />} hasNotice={false}>
      {children}
    </FrameLayout>
  );
}

/** The sidebar on a wide window, the tab bar (if any) on a narrow one. */
function FrameLayout({
  isWide,
  sidebar,
  tabBar,
  hasNotice = true,
  children,
}: {
  isWide: boolean;
  sidebar: ReactNode;
  tabBar?: ReactNode;
  /**
   * The notice of Safari's storage belongs to the frame of the tabs alone: a screen above them keeps them below it, so a
   * second notice there would be the same one twice in the page.
   */
  hasNotice?: boolean;
  children: ReactNode;
}) {
  return (
    <SafeAreaView edges={isWide ? [] : ['top']} style={styles.frame}>
      <View style={styles.row}>
        {isWide && sidebar}
        <View style={styles.main}>
          <ShellHeader hasSearch={!isWide} />
          {hasNotice && <StorageNotice />}
          {children}
        </View>
      </View>
      {!isWide && tabBar}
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

function TabsSidebar() {
  return <ShellSidebar tabEntryOf={useTabEntries()} />;
}

/** A row that opens its route; outside the tabs, as above them, the tab navigator takes it from there. */
function useRouteEntry(): (destination: Destination) => NavigationEntry {
  const { t } = useI18n();
  return (destination) => ({
    key: destination.id,
    label: t(keyOf(destination.title_key)),
    icon: iconOf(destination),
    isSelected: false,
    onPress: () => {
      router.navigate(destination.route);
    },
  });
}

/**
 * Rows in route-map order: the tabs, People, then the أنا groups; Settings at the bottom. Inside the tabs `tabEntryOf`
 * switches between them.
 */
function ShellSidebar({
  tabEntryOf,
}: {
  tabEntryOf?: (destination: Destination) => NavigationEntry;
}) {
  const { t } = useI18n();
  const routeEntryOf = useRouteEntry();
  const all = destinations();
  const current = resolveRoute(all, usePathname())?.destination.id;
  const lit = current === undefined ? undefined : sidebarRowOf(all, current);
  const entryOf = (destination: Destination): NavigationEntry => {
    const base = destination.phoneEntry.kind === 'tab' && tabEntryOf ? tabEntryOf : routeEntryOf;
    // Lit by the path, so search or a person on top of a tab lights its own row.
    return { ...base(destination), isSelected: destination.id === lit };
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
