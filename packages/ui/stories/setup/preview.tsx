// SPDX-License-Identifier: AGPL-3.0-only
import type { Preview } from '@storybook/react-vite';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  DirectionProvider,
  directionProps,
  ThemeProvider,
  ToastProvider,
  useTheme,
  WINDOW_WIDTHS,
} from '../../src/index.js';
import type { ReactNode } from 'react';

const sizes = { compact: 390, medium: 720, expanded: WINDOW_WIDTHS.expanded };

const preview: Preview = {
  parameters: {
    layout: 'fullscreen',
    controls: { disable: true },
    backgrounds: { disable: true },
    viewport: {
      options: Object.fromEntries(
        Object.entries(sizes).map(([name, width]) => [
          name,
          { name, styles: { width: `${String(width)}px`, height: '844px' }, type: 'desktop' },
        ]),
      ),
    },
  },
  globalTypes: {
    locale: {
      toolbar: {
        title: 'Language',
        icon: 'globe',
        items: [
          { value: 'ar', title: 'العربية' },
          { value: 'en', title: 'English' },
        ],
        dynamicTitle: true,
      },
    },
    theme: {
      toolbar: {
        title: 'Theme',
        icon: 'contrast',
        items: ['light', 'dark'],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { locale: 'ar', theme: 'light' },
  decorators: [
    (Story, { globals }) => {
      const locale = globals['locale'] === 'en' ? 'en' : 'ar';
      const direction = locale === 'ar' ? 'rtl' : 'ltr';
      const theme = globals['theme'] === 'dark' ? 'dark' : 'light';
      // Dialogs are outside the root and follow the page (docs/spikes/RTL.md). So do the colours of tokens.css.
      Object.assign(document.documentElement, { lang: locale, dir: direction });
      document.documentElement.dataset['theme'] = theme;
      return (
        <SafeAreaProvider>
          <ThemeProvider choice={theme} isSystemDark={false} hasMoreContrast={false}>
            <DirectionProvider direction={direction}>
              <Page direction={direction}>
                <ToastProvider closeLabel={locale === 'ar' ? 'اقفل' : 'Close'} route="gallery">
                  <Story />
                </ToastProvider>
              </Page>
            </DirectionProvider>
          </ThemeProvider>
        </SafeAreaProvider>
      );
    },
  ],
};

function Page({ direction, children }: { direction: 'rtl' | 'ltr'; children: ReactNode }) {
  const { colors } = useTheme();
  const root = directionProps(direction);
  return (
    <View {...root} style={[styles.page, { backgroundColor: colors.background }, root.style]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, minHeight: '100%' } });

export default preview;
