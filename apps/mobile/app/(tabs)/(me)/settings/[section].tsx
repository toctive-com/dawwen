// SPDX-License-Identifier: AGPL-3.0-only
import { settingsSectionOf } from '@dawwen/core';
import { useWindowClass } from '@dawwen/ui';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { SettingsSectionScreen } from '../../../../src/settings/section-screen';
import { LINK_NOT_FOUND } from '../../../../src/shell/links';

/**
 * `dawwen://settings/<section>`. A phone checks the link before the router (app/+native-intent.tsx); a browser reaches
 * this route with any address, so an unknown section goes where any unknown place goes: Today, with the toast.
 */
export default function Section() {
  const { section: id } = useLocalSearchParams<{ section: string }>();
  const section = settingsSectionOf(id);
  const isWide = useWindowClass() !== 'compact';
  if (!section) return <Redirect href={LINK_NOT_FOUND} />;
  return <SettingsSectionScreen section={section} hasHeading={isWide} />;
}
