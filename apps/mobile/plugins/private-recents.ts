// SPDX-License-Identifier: AGPL-3.0-only
import { type ConfigPlugin, withMainActivity } from 'expo/config-plugins';

const LINE = 'if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)';
const ON_CREATE = /super\.onCreate\((?:null|savedInstanceState)\)/;

/**
 * The app switcher of Android shows a picture of the last screen, taken before the app can draw its cover (F0.4 "App
 * lock", D-045). From Android 13 the app can refuse that picture, so the switcher shows a plain card. Older versions
 * see the cover that the app draws when it leaves the screen, which may come too late (docs/auth.md, "App lock").
 */
export function withoutRecentsPicture(source: string): string {
  if (source.includes(LINE)) return source;
  const match = ON_CREATE.exec(source);
  if (!match)
    throw new Error('MainActivity has no super.onCreate: update plugins/private-recents.ts');
  const end = match.index + match[0].length;
  return `${source.slice(0, end)}\n    ${LINE}${source.slice(end)}`;
}

const withPrivateRecents: ConfigPlugin = (config) =>
  withMainActivity(config, (next) => {
    if (next.modResults.language !== 'kt') throw new Error('MainActivity must be Kotlin');
    next.modResults.contents = withoutRecentsPicture(next.modResults.contents);
    return next;
  });

export default withPrivateRecents;
