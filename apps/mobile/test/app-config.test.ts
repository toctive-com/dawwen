// SPDX-License-Identifier: AGPL-3.0-only
import type { ExpoConfig } from 'expo/config';

const environment = process.env;

function configOf(variant: string): ExpoConfig {
  process.env = {
    ...environment,
    APP_VARIANT: variant,
    EXPO_PUBLIC_API_URL: 'https://api.example.com',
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

  it('runs on tablets and beside other apps', () => {
    expect(configOf('production').ios).toMatchObject({
      supportsTablet: true,
      requireFullScreen: false,
    });
  });
});
