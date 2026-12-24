// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { checkCapability, checkConfig, otherConfigs, refusedCrates } from './check-desktop.ts';

const capability = (permissions: unknown[], more: object = {}) => ({
  ...{ identifier: 'main', windows: ['main'], permissions },
  ...more,
});

test('single permissions of allowed plugins are fine', () => {
  const permissions = [
    'core:window:allow-set-title',
    'notification:allow-notify',
    { identifier: 'opener:allow-open-url', allow: [{ url: 'https://*' }, { url: 'mailto:*' }] },
    { identifier: 'fs:allow-read-file', allow: [{ path: '$APPDATA/audio/*' }, '$APPLOCALDATA'] },
  ];
  expect(checkCapability(capability(permissions))).toEqual([]);
});

test.each([
  ['shell:allow-open', 'not of an allowed plugin'],
  ['http:allow-fetch', 'not of an allowed plugin'],
  ['core:default', 'more than one permission'],
  ['notification:*', 'more than one permission'],
  ['core:webview:allow-create-webview-window', 'gives too much'],
  ['core:webview:allow-internal-toggle-devtools', 'gives too much'],
  [{ identifier: 'fs:allow-home-read-recursive', allow: ['$APPDATA/a'] }, 'gives too much'],
  ['opener:allow-open-url', 'needs a list'],
  [
    { identifier: 'opener:allow-open-url', allow: [{ url: 'file://*' }] },
    'may not open "file://*"',
  ],
  [{ identifier: 'opener:allow-open-url', allow: [{ url: '*' }] }, 'may not open "*"'],
  ['fs:allow-read-file', 'needs a list'],
  [{ identifier: 'fs:allow-read-file', allow: ['$HOME/**'] }, 'may not open "$HOME/**"'],
  [{ identifier: 'fs:allow-read-file', allow: ['$APPDATA/../a'] }, 'may not open "$APPDATA/../a"'],
])('refuses the permission %j', (permission, error) => {
  expect(checkCapability(capability([permission])).join()).toContain(error);
});

test('refuses rights for every window and for other sites', () => {
  expect(checkCapability(capability([], { windows: ['*'] })).join()).toContain('name each window');
  const remote = { remote: { urls: ['https://example.com'] } };
  expect(checkCapability(capability([], remote)).join()).toContain('remote');
});

test('refuses a config that opens the web view', () => {
  const security = {
    csp: "default-src 'self'",
    capabilities: ['main'],
    dangerousDisableAssetCspModification: ['style-src'],
  };
  const config = (more: object, app: object = {}) => ({
    app: { security: { ...security, ...more }, ...app },
  });
  expect(checkConfig(config({}), ['main'])).toEqual([]);
  expect(checkConfig(config({}), ['main', 'other']).join()).toContain('main, other');
  for (const more of [
    { csp: null },
    { capabilities: [] },
    { dangerousDisableAssetCspModification: true },
    { dangerousDisableAssetCspModification: ['script-src'] },
    { assetProtocol: { enable: true } },
  ]) {
    expect(checkConfig(config(more), ['main'])).not.toEqual([]);
  }
  expect(checkConfig(config({}, { withGlobalTauri: true }), ['main'])).not.toEqual([]);
});

test('refuses the Rust side of other plugins', () => {
  const cargo =
    'tauri-plugin-opener = "2"\ntauri-plugin-single-instance = "2.5.5"\ntauri-plugin-shell = { version = "2" }\n';
  expect(refusedCrates(cargo)).toEqual(['shell']);
  for (const features of [
    'features = ["devtools"]',
    "features = ['devtools']",
    'a = ["tauri/devtools"]',
  ]) {
    expect(refusedCrates(features)).toEqual(['devtools']);
  }
});

test('the server for tests is only in the app that is built for them', () => {
  const plugin = 'tauri-plugin-wdio-webdriver = { version = "2", optional = true }';
  const feature = 'e2e = ["dep:tauri-plugin-wdio-webdriver"]';
  const good = `[dependencies]\n${plugin}\n[features]\n${feature}`;
  expect(refusedCrates(good)).toEqual([]);
  for (const bad of [
    good.replace(', optional = true', ''),
    `${good}\ndefault = ["e2e"]`,
    `${good}\ncustom-protocol = [\n  "e2e",\n]`,
    `${good}\nother = ["dep:tauri-plugin-wdio-webdriver"]`,
    `${good}\n[target.'cfg(windows)'.dependencies]\ntauri-plugin-wdio-webdriver = "2"`,
  ]) {
    expect(refusedCrates(bad)).toContain('wdio-webdriver');
  }
});

test('refuses a second config, which Tauri would prefer', () => {
  const files = ['tauri.conf.json', 'tauri.linux.conf.json', 'Tauri.toml', 'Cargo.toml', 'src'];
  expect(otherConfigs(files)).toEqual(['tauri.linux.conf.json', 'Tauri.toml']);
});
