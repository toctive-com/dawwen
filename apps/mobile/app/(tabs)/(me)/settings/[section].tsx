// SPDX-License-Identifier: AGPL-3.0-only
import { settingsSectionOf } from '@dawwen/core';
import { useWindowClass } from '@dawwen/ui';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { SettingsSectionScreen } from '../../../../src/settings/section-screen';

/** `dawwen://settings/<section>`. The link check lets only known sections through; anything else goes to the list. */
export default function Section() {
  const { section: id } = useLocalSearchParams<{ section: string }>();
  const section = settingsSectionOf(id);
  const isWide = useWindowClass() !== 'compact';
  if (!section) return <Redirect href="/settings" />;
  return <SettingsSectionScreen section={section} hasHeading={isWide} />;
}
