// SPDX-License-Identifier: AGPL-3.0-only
import type { ExpoConfig } from 'expo/config';
import type { AndroidConfig, Mod } from 'expo/config-plugins';
import withKeepOpen from '../plugins/keep-open';
import { withoutRecentsPicture } from '../plugins/private-recents';

const environment = process.env;

function configOf(variant: string): ExpoConfig {
  process.env = {
    ...environment,
    APP_VARIANT: variant,
    EXPO_PUBLIC_API_URL: 'https://api.example.com',
    EXPO_PUBLIC_POWERSYNC_URL: 'https://sync.example.com',
  };
  let config: ExpoConfig | undefined;
  jest.isolateModules(() => {
    config = jest.requireActual<{ default: ExpoConfig }>('../app.config').default;
  });
  if (!config) throw new Error('app.config.ts was not loaded');
  return config;
}

afterEach(() => {
  process.env = environment;
});

describe('app.config', () => {
  it.each([
    ['development', 'com.toctive.dawwen.dev'],
    ['preview', 'com.toctive.dawwen.preview'],
    ['production', 'com.toctive.dawwen'],
  ])('gives %s an id of its own, so that it installs next to the others', (variant, id) => {
    const { android, ios } = configOf(variant);
    expect([android?.package, ios?.bundleIdentifier]).toEqual([id, id]);
  });

  it('[T4.7-01] opens the links of dawwen.toctive.com in the production app only (D-014)', () => {
    const { ios, android } = configOf('production');
    expect(ios?.associatedDomains).toEqual(['applinks:dawwen.toctive.com']);
    const [filter] = android?.intentFilters ?? [];
    expect(filter).toMatchObject({ action: 'VIEW', autoVerify: true });
    expect(filter?.data).toEqual(
      expect.arrayContaining([
        { scheme: 'https', host: 'dawwen.toctive.com', path: '/today' },
        { scheme: 'https', host: 'dawwen.toctive.com', path: '/people' },
        { scheme: 'https', host: 'dawwen.toctive.com', pathPrefix: '/people/' },
        { scheme: 'https', host: 'dawwen.toctive.com', pathPrefix: '/auth/' },
      ]),
    );
    for (const variant of ['development', 'preview']) {
      const other = configOf(variant);
      expect([other.ios?.associatedDomains, other.android?.intentFilters]).toEqual([
        undefined,
        undefined,
      ]);
    }
  });

  it('keeps notes out of the backups of Google', () => {
    expect(configOf('production').android?.allowBackup).toBe(false);
  });

  it('asks for no right to the files of the phone or to draw over other apps', () => {
    expect(configOf('production').android?.blockedPermissions).toEqual(
      expect.arrayContaining([
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.SYSTEM_ALERT_WINDOW',
      ]),
    );
  });

  it('asks only for approximate location, while the app is open (D-042)', () => {
    expect(configOf('production').android?.blockedPermissions).toContain(
      'android.permission.ACCESS_FINE_LOCATION',
    );
    const plugin = configOf('production').plugins?.find(
      (entry) => Array.isArray(entry) && entry[0] === 'expo-location',
    );
    expect(plugin).toEqual([
      'expo-location',
      expect.objectContaining({
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
        locationFullAccuracyPermission: false,
        motionUsagePermission: false,
        isIosReducedAccuracyByDefault: true,
      }),
    ]);
    // No background location and no foreground service: both are off unless asked for.
    const options = (plugin as [string, Record<string, unknown>])[1];
    expect(options.isAndroidBackgroundLocationEnabled).toBeUndefined();
    expect(options.isIosBackgroundLocationEnabled).toBeUndefined();
    expect(options.isAndroidForegroundServiceEnabled).toBeUndefined();
  });

  it.each(['development', 'preview', 'production'])(
    'tells the %s app its variant, so checks for testers stay out of production',
    (variant) => {
      expect(configOf(variant).extra).toEqual({ variant });
    },
  );

  it('builds SQLite with SQLCipher for Android and iOS alike', () => {
    // op-sqlite reads this at build time: Gradle from apps/mobile/package.json, CocoaPods from the first package.json
    // above pnpm's store, which is the root's. A difference would leave one of them unencrypted.
    const optionsOf = (path: string) =>
      (jest.requireActual<Record<string, unknown>>(path) as { 'op-sqlite'?: unknown })['op-sqlite'];
    expect(optionsOf('../package.json')).toEqual({ sqlcipher: true });
    expect(optionsOf('../../../package.json')).toEqual(optionsOf('../package.json'));
  });

  it('runs on tablets and beside other apps', () => {
    expect(configOf('production').ios).toMatchObject({
      supportsTablet: true,
      requireFullScreen: false,
    });
  });

  it('keeps the screen of Android open when the density or the letters change', async () => {
    const config = withKeepOpen({ name: 'test', slug: 'test' }) as {
      mods?: { android?: { manifest?: Mod<AndroidConfig.Manifest.AndroidManifest> } };
    };
    const activity = {
      $: { 'android:name': '.MainActivity', 'android:configChanges': 'orientation|density' },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
          category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
        },
      ],
    };
    const modResults = {
      manifest: { $: {}, application: [{ $: { 'android:name': '.App' }, activity: [activity] }] },
    };
    await config.mods?.android?.manifest?.({ modResults, modRequest: {} } as never);
    expect(activity.$['android:configChanges']).toBe('orientation|density|fontScale');
    expect(configOf('production').plugins).toContain('./plugins/keep-open.ts');
    // Signable with a free Apple account until the pushes of T4.3-22 (SPIKE-10 rule 10).
    expect(configOf('production').plugins).toContainEqual([
      'expo-notifications',
      { enableRemoteNotifications: false },
    ]);
  });

  it('keeps the notes out of the app switcher of Android 13 and later (D-045)', () => {
    const activity = `class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme);
    super.onCreate(null)
  }
}`;
    const changed = withoutRecentsPicture(activity);
    expect(changed).toContain(
      'super.onCreate(null)\n    if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)',
    );
    expect(withoutRecentsPicture(changed)).toBe(changed);
    expect(() => withoutRecentsPicture('class MainActivity')).toThrow('super.onCreate');
    const plugins = configOf('production').plugins;
    expect(plugins).toContain('./plugins/private-recents.ts');
    expect(plugins).toContainEqual(['expo-local-authentication', expect.objectContaining({})]);
  });
});
