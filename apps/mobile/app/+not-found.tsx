// SPDX-License-Identifier: AGPL-3.0-only
import { useToast } from '@dawwen/ui';
import { Redirect } from 'expo-router';
import { useEffect } from 'react';
import { useSession } from '../src/auth/provider';
import { useI18n } from '../src/i18n';

/**
 * A link to a place this build does not have, such as `dawwen://letters` before M6 (E4 F4.7 edge case): Today, and a toast
 * that says so. Nothing of the link is kept or logged here.
 */
export default function NotFound() {
  const toast = useToast();
  const { t } = useI18n();
  const status = useSession().status;
  useEffect(() => {
    if (status === 'signed_in') toast.show({ message: t('shell.not_yet') });
  }, [status, toast, t]);
  // While the stored session is read: whether to say it is known only after.
  if (status === 'loading') return null;
  return <Redirect href="/today" />;
}
