// SPDX-License-Identifier: AGPL-3.0-only
// The switcher of the header (F4.1 Behavior 5, T4.1-06): the scope chip opens a sheet on a phone and a popover on web
// and desktop, and Ctrl/Cmd+0…9 switch on web and desktop. The header is in the first route of the web build, so the
// list (switcher-panel.tsx) and the keys (switch-keys.ts) come with `import()` and weigh nothing until they are needed.
import type { ActiveScope } from '@dawwen/core';
import {
  type Anchor,
  Popover,
  Sheet,
  SPACING,
  StatusButton,
  Text,
  useToast,
  WorkspacePill,
} from '@dawwen/ui';
import { useActiveScope, useQuery } from '@dawwen/sync/client';
import { isTauri } from '@tauri-apps/api/core';
import { router } from 'expo-router';
import {
  type ComponentRef,
  type ComponentType,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import type { SwitcherPanelProps, SwitcherRow } from './switcher-panel';
import { lookOf } from './workspace-list';

/** The live workspaces in the order of the user, with the other name that search also finds. */
export const SWITCHER_QUERY =
  'SELECT id, name, name_alt, kind, color, icon FROM workspaces ' +
  'WHERE deleted_at IS NULL AND archived_at IS NULL ORDER BY sort_key, id';

const isWeb = Platform.OS === 'web';

/** Which chip shows: the workspace, or the portfolio. */
const chipOf = (scope: ActiveScope): string =>
  scope.kind === 'workspace' ? scope.id : 'portfolio';

/**
 * The chip of the portfolio and that of a workspace are different buttons, so a switch puts a new one in the page and
 * the browser drops the focus to the body. These give it back to the button in the chip (web only).
 */
const elementOf = (view: ComponentRef<typeof View> | null) => view as unknown as HTMLElement | null;
const hasFocus = (view: ComponentRef<typeof View> | null): boolean =>
  Boolean(elementOf(view)?.contains(document.activeElement));
const focusChip = (view: ComponentRef<typeof View> | null): void => {
  elementOf(view)?.querySelector<HTMLElement>('[role="button"]')?.focus();
};

type Panel = ComponentType<SwitcherPanelProps>;
let loading: Promise<Panel> | undefined;

/** The list, loaded once. A load that fails (offline, before the chunk was ever fetched) is tried again next time. */
function loadPanel(): Promise<Panel> {
  loading ??= import('./switcher-panel').then(
    (module) => module.default,
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/** The scope chip of the header and the switcher it opens. */
export function ScopeSwitcher() {
  const { t } = useI18n();
  const { scope, setScope } = useActiveScope();
  const { data: rows } = useQuery<SwitcherRow>(SWITCHER_QUERY);
  const trigger = useRef<ComponentRef<typeof View>>(null);
  const [isOpen, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor>();
  // The list once it has loaded; `'failed'` when it could not, until the switcher opens again.
  const [panel, setPanel] = useState<Panel | 'failed'>();
  const toast = useToast();
  // The chip to focus once it shows: after a choice in the list, or a key pressed while the chip had the focus.
  const focusAfter = useRef<string>(undefined);
  const switchTo = (next: ActiveScope, keepFocus: boolean) => {
    focusAfter.current = keepFocus ? chipOf(next) : undefined;
    setScope(next).catch(() => {
      focusAfter.current = undefined;
      toast.show({ message: t('switcher.failed'), tone: 'danger' });
    });
  };
  const keysOf = useSwitchKeys(rows, (next) => {
    switchTo(next, hasFocus(trigger.current));
  });

  const open = () => {
    if (panel === undefined || panel === 'failed') {
      loadPanel().then(
        (loaded) => {
          setPanel(() => loaded);
        },
        () => {
          setPanel('failed');
        },
      );
    }
    if (!isWeb) {
      setOpen(true);
      return;
    }
    trigger.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height });
      setOpen(true);
    });
  };
  const close = () => {
    setOpen(false);
  };
  const workspace =
    scope.kind === 'workspace' ? rows.find((row) => row.id === scope.id) : undefined;
  const chip = workspace ? workspace.id : 'portfolio';

  // After the popover has closed and given the focus back, to the old chip if the switch removed it.
  useEffect(() => {
    if (!isWeb || isOpen || focusAfter.current !== chip) return undefined;
    const timer = setTimeout(() => {
      focusAfter.current = undefined;
      focusChip(trigger.current);
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [chip, isOpen]);

  let content: ReactNode = null;
  if (panel === 'failed') {
    content = (
      <Text color="muted" style={styles.failed}>
        {t('switcher.unavailable')}
      </Text>
    );
  } else if (panel) {
    const SwitcherPanel = panel;
    content = (
      <SwitcherPanel
        rows={rows}
        scope={scope}
        keysOf={keysOf}
        isInSheet={!isWeb}
        onChoose={(next) => {
          close();
          switchTo(next, true);
        }}
        onManage={() => {
          close();
          router.navigate('/w');
        }}
      />
    );
  }

  return (
    <View ref={trigger} collapsable={false} style={styles.trigger}>
      {workspace ? (
        <WorkspacePill
          workspace={{ name: workspace.name, ...lookOf(workspace) }}
          onPress={open}
          opens={isOpen}
          testID="scope"
        />
      ) : (
        <StatusButton
          label={t('shell.portfolio')}
          icon="layout-grid"
          onPress={open}
          opens={isOpen}
          testID="scope"
        />
      )}
      {isWeb ? (
        <Popover
          isOpen={isOpen}
          onClose={close}
          anchor={anchor}
          label={t('switcher.title')}
          minWidth={280}
          maxWidth={360}
          testID="switcher-popover"
        >
          {content}
        </Popover>
      ) : (
        <Sheet
          isOpen={isOpen}
          onClose={close}
          title={t('switcher.title')}
          closeLabel={t('app.close')}
        >
          {content}
        </Sheet>
      )}
    </View>
  );
}

/**
 * Ctrl/Cmd+0…9 on web and desktop (F4.1 Behavior 5), with the workspaces of the moment of the key. Returns the text of
 * each shortcut for the list, once the keys have loaded; phones have none.
 */
function useSwitchKeys(
  rows: readonly SwitcherRow[],
  onSwitch: (scope: ActiveScope) => void,
): ((place: number) => string | undefined) | undefined {
  const ids = useRef<readonly string[]>([]);
  const latest = useRef(onSwitch);
  const [keysOf, setKeysOf] = useState<(place: number) => string | undefined>();
  useEffect(() => {
    ids.current = rows.map((row) => row.id);
    latest.current = onSwitch;
  });
  useEffect(() => {
    if (!isWeb) return undefined;
    let stop: (() => void) | undefined;
    let isGone = false;
    import('./switch-keys').then(
      ({ keysOfThisKeyboard, listenForSwitchKeys }) => {
        if (isGone) return;
        setKeysOf(() => keysOfThisKeyboard());
        stop = listenForSwitchKeys({
          place: isTauri() ? 'desktop' : 'web',
          workspaceIds: () => ids.current,
          onSwitch: (scope) => {
            latest.current(scope);
          },
        });
      },
      // Offline before the chunk was ever fetched: the keys wait for the next start, the switcher still works.
      () => undefined,
    );
    return () => {
      isGone = true;
      stop?.();
    };
  }, []);
  return keysOf;
}

const styles = StyleSheet.create({
  trigger: { alignSelf: 'flex-start', maxWidth: '100%' },
  failed: { padding: SPACING.lg },
});
