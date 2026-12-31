// SPDX-License-Identifier: AGPL-3.0-only
// The frame of app/(tabs) in a browser. Expo Router loads that layout at every start to read its `unstable_settings`,
// also on the way of a signed-out visitor to the sign-in page, the first route of the web app (06-quality §5). So the
// frame, with all the shell behind it, loads once the app knows a session (`preloadTabsFrame`), not with the layout.
// Phones keep it in their one bundle: tabs-frame.native.tsx.
//
// Not React.lazy: React shows the content of a Suspense boundary that waited no sooner than 300 ms after its fallback,
// and Expo Router's own boundaries of the screens below wait again, so every start of a signed-in page got slower.
//
// The frame's chunk can fail to load: a connection that drops, or a tab left open across a deploy, whose old chunks are
// gone. Then it is tried again after 1, 2 and 4 s and whenever the browser is back online; after that the page says so
// and offers to try again, and a try that fails while the browser is online reloads the page, which takes the chunks of
// the current deploy.
import { Button, SPACING } from '@dawwen/ui';
import { type ComponentType, useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Notice } from '../auth/auth-page';
import { useI18n } from '../i18n';

/** The waits before the automatic tries after a failed load; one more failure shows the page's message. */
export const RETRY_DELAYS_MS = [1000, 2000, 4000] as const;

let loaded: ComponentType | undefined;
let loading: Promise<ComponentType> | undefined;

/** The frame, loaded once; a failed load is forgotten, so the next call tries again. */
function loadFrame(): Promise<ComponentType> {
  loading ??= import('./frame').then(
    ({ ShellFrame }) => (loaded = ShellFrame),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/**
 * Starts loading the frame as soon as the stored session is known. A failure here is left to `TabsFrame`, which tries
 * again and tells the user.
 */
export function preloadTabsFrame(): void {
  loadFrame().catch(() => undefined);
}

const isOnline = (): boolean => globalThis.navigator?.onLine !== false;

const reloadPage = (): void => globalThis.location?.reload();

/** Nothing, on the page's background, until the frame is there; then the frame. */
export function TabsFrame({
  reload = reloadPage,
}: {
  /** For tests. */
  reload?: () => void;
}) {
  const [Frame, setFrame] = useState(() => loaded);
  const [failures, setFailures] = useState(0);
  /** Each change starts a load. */
  const [attempt, setAttempt] = useState(0);
  /** Whether the running load was asked for with the button. */
  const asked = useRef(false);

  useEffect(() => {
    if (Frame) return;
    let current = true;
    loadFrame().then(
      (frame) => {
        if (current) setFrame(() => frame);
      },
      () => {
        if (!current) return;
        // Online and still missing: the chunk is not on the server any more.
        if (asked.current && isOnline()) reload();
        asked.current = false;
        setFailures((count) => count + 1);
      },
    );
    return () => {
      current = false;
    };
  }, [Frame, attempt, reload]);

  const isWaiting = !Frame && failures > 0 && failures <= RETRY_DELAYS_MS.length;
  useEffect(() => {
    if (!isWaiting) return;
    const timer = setTimeout(() => setAttempt((count) => count + 1), RETRY_DELAYS_MS[failures - 1]);
    return () => clearTimeout(timer);
  }, [isWaiting, failures]);

  const hasFailed = !Frame && failures > 0;
  useEffect(() => {
    if (!hasFailed) return;
    const target = globalThis as Partial<Pick<Window, 'addEventListener' | 'removeEventListener'>>;
    const retry = () => setAttempt((count) => count + 1);
    target.addEventListener?.('online', retry);
    return () => target.removeEventListener?.('online', retry);
  }, [hasFailed]);

  const retryNow = useCallback(() => {
    asked.current = true;
    setAttempt((count) => count + 1);
  }, []);

  if (Frame) return <Frame />;
  if (failures <= RETRY_DELAYS_MS.length) return null;
  return <FrameFailed onRetry={retryNow} />;
}

function FrameFailed({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <View style={styles.failed}>
      <Notice testID="frame-failed">{t('shell.frame_failed')}</Notice>
      <Button label={t('shell.frame_retry')} onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  failed: {
    flex: 1,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    justifyContent: 'center',
    gap: SPACING.lg,
    padding: SPACING.lg,
  },
});
