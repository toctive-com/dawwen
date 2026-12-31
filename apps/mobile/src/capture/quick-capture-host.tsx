// SPDX-License-Identifier: AGPL-3.0-only
// The quick-capture sheet in a browser. The root layout holds it, and the root layout is on the first route of the web
// app (06-quality §5), but the sheet brings the parser of @dawwen/core and the sync client with it. So it loads the first
// time it opens, and stays mounted from then on, which keeps what was written across a close. Phones keep it in their
// one bundle: quick-capture-host.native.tsx.
import { useToast } from '@dawwen/ui';
import { type ComponentType, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { closeQuickCapture, useIsQuickCaptureOpen } from './quick-capture-store';

let loaded: ComponentType | undefined;
let loading: Promise<ComponentType> | undefined;

/** The sheet, loaded once; a failed load is forgotten, so the next open tries again. */
function loadSheet(): Promise<ComponentType> {
  loading ??= import('./quick-capture').then(
    ({ QuickCaptureHost }) => (loaded = QuickCaptureHost),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/** Nothing until the sheet first opens; then the sheet, for good. */
export function QuickCaptureHost() {
  const isOpen = useIsQuickCaptureOpen();
  const [Sheet, setSheet] = useState(() => loaded);
  const { t } = useI18n();
  const toast = useToast();

  useEffect(() => {
    if (Sheet || !isOpen) return;
    let current = true;
    loadSheet().then(
      (sheet) => {
        if (current) setSheet(() => sheet);
      },
      () => {
        if (!current) return;
        // Closed, so that pressing "+" again tries again; nothing was written yet.
        closeQuickCapture();
        toast.show({ message: t('shell.frame_failed') });
      },
    );
    return () => {
      current = false;
    };
  }, [Sheet, isOpen, t, toast]);

  return Sheet ? <Sheet /> : null;
}
