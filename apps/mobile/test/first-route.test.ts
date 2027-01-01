// SPDX-License-Identifier: AGPL-3.0-only
// The modules that the web build swaps in to keep its first route small (metro/first-route.js, T0.7-19), and the
// stand-ins themselves: each must still give its importer everything it uses.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parsePhoneNumberFromString as library } from 'libphonenumber-js';
import { z } from 'zod';
import config from '../app.config';
import {
  firstRouteFile as resolve,
  type Places,
  POWERSYNC_FOR_METRO,
  standIns,
} from '../metro/first-route';
import { parsePhoneNumberFromString } from '../src/phone-numbers';
import * as zodLocales from '../src/zod-locales';

const ROOT = join(__dirname, '../../..');
/** Where Zod's own modules lie: pnpm puts the package under node_modules/.pnpm/zod@<version>/node_modules/zod. */
const ZOD = join(ROOT, 'node_modules/.pnpm/zod@4.0.0/node_modules/zod/v4');
const CORE_PHONE = join(ROOT, 'packages/core/dist/phone.js');
const PLACES: Places = {
  src: join(ROOT, 'apps/mobile/src'),
  phoneLibrary: dirname(require.resolve('libphonenumber-js/package.json')),
  // As metro.config.ts finds it: the package exports no package.json, and both of its entries lie one folder deep.
  powerSyncWeb: dirname(dirname(require.resolve('@powersync/web'))),
};
const STAND_INS = standIns(PLACES);
const firstRouteFile = (moduleName: string, from: string, platform: string | null) =>
  resolve(PLACES, moduleName, from, platform);

describe('the web build', () => {
  test.each([['classic/external.js'], ['core/index.js'], ['mini/external.js']])(
    "takes English only from Zod's index of languages, as %s imports it",
    (entry) => {
      expect(firstRouteFile('../locales/index.js', join(ZOD, entry), 'web')).toBe(
        STAND_INS.zodLocales,
      );
    },
  );

  test('takes only the parser of libphonenumber-js for normalizePhone of @dawwen/core', () => {
    expect(firstRouteFile('libphonenumber-js', CORE_PHONE, 'web')).toBe(STAND_INS.phoneNumbers);
    expect(
      firstRouteFile('libphonenumber-js', join(ROOT, 'packages/core/src/phone.ts'), 'web'),
    ).toBe(STAND_INS.phoneNumbers);
    const parser = firstRouteFile(
      'libphonenumber-js/es6/parsePhoneNumber.js',
      STAND_INS.phoneNumbers,
      'web',
    );
    expect(parser).toBe(join(PLACES.phoneLibrary, 'es6/parsePhoneNumber.js'));
    expect(existsSync(parser!)).toBe(true);
  });

  test("takes PowerSync's build for React Native on the web, whose workers are the app's own", () => {
    const file = firstRouteFile(
      '@powersync/web',
      join(ROOT, 'apps/mobile/src/sync/database.ts'),
      'web',
    );
    expect(file).toBe(join(PLACES.powerSyncWeb, POWERSYNC_FOR_METRO));
    expect(existsSync(file!)).toBe(true);
    // The build that PowerSync's `exports` give to React Native on the web.
    const manifest = JSON.parse(
      readFileSync(join(PLACES.powerSyncWeb, 'package.json'), 'utf8'),
    ) as {
      exports: Record<string, Record<string, string>>;
    };
    expect(manifest.exports['.']!['react-native-web']).toBe(`./${POWERSYNC_FOR_METRO}`);
    // It starts no worker by itself, so Expo keeps the granular chunks.
    expect(readFileSync(file!, 'utf8')).not.toMatch(/new (?:Shared)?Worker\(new URL\(/);
  });

  test('gives database.ts every value that it takes from @powersync/web', () => {
    const build = readFileSync(join(PLACES.powerSyncWeb, POWERSYNC_FOR_METRO), 'utf8');
    const exported = [...build.matchAll(/^export \{([^}]*)\}/gm)].flatMap(([, names]) =>
      names!.split(',').map((name) =>
        name
          .trim()
          .split(/\s+as\s+/)
          .pop()!,
      ),
    );
    const source = readFileSync(join(ROOT, 'apps/mobile/src/sync/database.ts'), 'utf8');
    const taken = [
      ...source.matchAll(/const \{([^}]*)\} = await import\('@powersync\/web'\)/g),
    ].flatMap(([, names]) => names!.split(',').map((name) => name.trim()));
    expect(taken).toEqual(['PowerSyncDatabase', 'WASQLiteVFS']);
    expect(exported).toEqual(expect.arrayContaining(taken));
  });

  test('splits the shared modules by the routes that need them', () => {
    expect(config.experiments?.chunking?.mode).toBe('granular');
  });

  test('leaves every other import to Metro', () => {
    // Another importer may use what the stand-in lacks.
    expect(firstRouteFile('libphonenumber-js', join(ROOT, 'apps/mobile/src/x.ts'), 'web')).toBe(
      undefined,
    );
    expect(firstRouteFile('../locales/index.js', join(ZOD, 'locales/ar.js'), 'web')).toBe(
      undefined,
    );
    expect(firstRouteFile('zod', CORE_PHONE, 'web')).toBe(undefined);
    expect(firstRouteFile('libphonenumber-js/es6/parsePhoneNumber.js', CORE_PHONE, 'web')).toBe(
      undefined,
    );
  });

  test.each(['ios', 'android', null])('changes nothing for %s', (platform) => {
    expect(firstRouteFile('../locales/index.js', join(ZOD, 'classic/external.js'), platform)).toBe(
      undefined,
    );
    expect(firstRouteFile('libphonenumber-js', CORE_PHONE, platform)).toBe(undefined);
    expect(firstRouteFile('@powersync/web', join(ROOT, 'apps/mobile/src/x.ts'), platform)).toBe(
      undefined,
    );
  });
});

describe('the stand-in for libphonenumber-js', () => {
  test.each([
    ['010 1234 5678', 'EG'],
    ['+20 2 2345 6789', 'EG'],
    ['0020 12 3456 7890', 'EG'],
    ['+44 20 7946 0958', 'EG'],
    ['202-555-0143', 'US'],
    ['12', 'EG'],
    ['not a number', 'EG'],
    ['', 'EG'],
  ] as const)('parses %s as the library does', (typed, region) => {
    const ours = parsePhoneNumberFromString(typed, region);
    const theirs = library(typed, region);
    expect(ours?.number).toBe(theirs?.number);
    expect(ours?.country).toBe(theirs?.country);
    expect(ours?.nationalNumber).toBe(theirs?.nationalNumber);
    expect(ours?.isValid()).toBe(theirs?.isValid());
  });

  test('is all that @dawwen/core takes from the library', () => {
    const source = readFileSync(join(ROOT, 'packages/core/src/phone.ts'), 'utf8');
    const imports = [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'libphonenumber-js'/g)];
    expect(imports).toHaveLength(1);
    const values = imports[0]![1]!
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name && !name.startsWith('type '));
    expect(values).toEqual(['parsePhoneNumberFromString']);
  });
});

/** Every TypeScript file below `dir`, without node_modules and builds. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("the stand-in for Zod's languages", () => {
  test('gives the English that Zod configures by itself', () => {
    expect(Object.keys(zodLocales)).toEqual(['en']);
    expect(zodLocales.en().localeError).toBeInstanceOf(Function);
    expect(z.string().safeParse(1).error?.issues[0]?.message).toBe(
      'Invalid input: expected string, received number',
    );
  });

  test('is enough because no code of the apps and packages picks another language', () => {
    const roots = [
      join(ROOT, 'apps/mobile/app'),
      join(ROOT, 'apps/mobile/src'),
      ...readdirSync(join(ROOT, 'packages')).map((name) => join(ROOT, 'packages', name, 'src')),
    ].filter(existsSync);
    const pickers = roots
      .flatMap(sources)
      .filter((file) =>
        /\b(?:z|core)\.locales\b|from 'zod\/(?:v4\/)?locales/.test(readFileSync(file, 'utf8')),
      )
      .map((file) => file.slice(ROOT.length + 1));
    expect(pickers).toEqual(['apps/mobile/src/zod-locales.ts']);
  });
});

test('PowerSync for the browser loads at the first start of the sync, not with the first route', () => {
  const source = readFileSync(join(ROOT, 'apps/mobile/src/sync/database.ts'), 'utf8');
  const staticImports = [...source.matchAll(/^import (?!type )[^;]*from '@powersync\/web';/gm)];
  expect(staticImports).toEqual([]);
  expect(source).toContain("await import('@powersync/web')");
});

/** The modules that opening `/` loads before the sign-in page shows, as Expo Router reaches them. */
const FIRST_ROUTE = [
  'apps/mobile/index.ts',
  'apps/mobile/app/_layout.tsx',
  'apps/mobile/app/index.tsx',
  // Loaded for its `unstable_settings` while the stored session is read, also for a visitor who has none.
  'apps/mobile/app/(tabs)/_layout.tsx',
  'apps/mobile/app/sign-in.tsx',
  'apps/mobile/app/+not-found.tsx',
  // The layouts of the groups inside it, which have no path of their own: Expo Router loads those of app/(tabs)/(w) at
  // `/` too (seen in the web export), so every such layout counts, also one that a later change adds.
  ...groupLayouts('apps/mobile/app/(tabs)'),
];

/** The `_layout.tsx` of every folder under `folder` that is a group, `(name)`, inside groups only. */
function groupLayouts(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\(.+\)$/.test(entry.name))
    .flatMap((entry) => {
      const group = `${folder}/${entry.name}`;
      const layout = `${group}/_layout.tsx`;
      return [...(existsSync(join(ROOT, layout)) ? [layout] : []), ...groupLayouts(group)];
    });
}

const EXTENSIONS = ['.tsx', '.ts', '.js'];

/** The file of a web build that a path without its extension, or a folder with an index, stands for. */
function fileOf(path: string): string | undefined {
  const bare = path.replace(/\.js$/, '');
  const candidates = [
    path,
    ...EXTENSIONS.map((e) => bare + e),
    ...EXTENSIONS.map((e) => join(bare, 'index' + e)),
  ];
  return candidates.find((file) => existsSync(file) && statSync(file).isFile());
}

/** A package of the repo by its `exports`, as the sources (`@dawwen/source`); undefined for a library. */
function packageFile(specifier: string): string | undefined {
  const [, name, subpath] = /^@dawwen\/([^/]+)(\/.+)?$/.exec(specifier) ?? [];
  if (!name) return undefined;
  const folder = join(ROOT, 'packages', name);
  const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as {
    exports: Record<string, Record<string, string>>;
  };
  const entry = manifest.exports[`.${subpath ?? ''}`];
  if (!entry) throw new Error(`${specifier} is not exported`);
  return join(folder, entry['@dawwen/source']!);
}

/**
 * Every module of the repo that `entries` import, also through others, in the web build: imports of values only, as
 * `import type` brings no code, and without `import()`, which loads later. Libraries are left out.
 */
function staticGraph(entries: string[]): Set<string> {
  const seen = new Set(entries.map((entry) => join(ROOT, entry)));
  const queue = [...seen];
  for (let file = queue.shift(); file; file = queue.shift()) {
    const source = readFileSync(file, 'utf8');
    for (const [, specifier] of source.matchAll(
      /^\s*(?:import|export)\s+(?!type\s)(?:[^;'"]*?\sfrom\s+)?'([^']+)'/gm,
    )) {
      const target = specifier!.startsWith('.')
        ? fileOf(join(dirname(file), specifier!))
        : packageFile(specifier!);
      if (target && !seen.has(target)) {
        seen.add(target);
        queue.push(target);
      }
    }
  }
  return new Set([...seen].map((file) => file.slice(ROOT.length + 1)));
}

describe('the first route of the web app', () => {
  const graph = staticGraph(FIRST_ROUTE);

  test('reaches the modules of the sign-in page', () => {
    // The check below means something only while the walk finds these.
    expect([...graph]).toEqual(
      expect.arrayContaining([
        'apps/mobile/src/auth/provider.tsx',
        'apps/mobile/src/sync/provider.tsx',
        'apps/mobile/src/shell/tabs-frame.tsx',
        'packages/sync/src/client/react.ts',
        'packages/core/src/enums.ts',
        'apps/mobile/app/(tabs)/(w)/(projects)/_layout.tsx',
        'apps/mobile/src/projects/layout.tsx',
      ]),
    );
  });

  // Metro does not tree-shake: one import of an index brings every module behind it. These load when they are needed.
  test.each([
    ['the index of @dawwen/core', 'packages/core/src/index.ts'],
    ['the index of the sync client', 'packages/sync/src/client/index.ts'],
    ['the sync client itself', 'packages/sync/src/client/client.ts'],
    ['the start of the sync', 'apps/mobile/src/sync/start.ts'],
    ['the frame of a signed-in user', 'apps/mobile/src/shell/frame.tsx'],
    [
      'the list of projects, which the layout of a workspace loads',
      'apps/mobile/src/projects/project-list.tsx',
    ],
    ['the models of projects', 'apps/mobile/src/projects/model.ts'],
  ])('does not import %s', (_, file) => {
    expect(graph.has(file)).toBe(false);
  });
});

test('loads the frame of the tabs without a Suspense boundary, which holds every signed-in start back', () => {
  // React reveals a boundary that waited at the earliest 300 ms after its fallback; Expo Router's screens wait again
  // below it. On WebKit that doubled the time to every signed-in page (src/shell/tabs-frame.tsx).
  const source = readFileSync(join(ROOT, 'apps/mobile/src/shell/tabs-frame.tsx'), 'utf8');
  expect(source).not.toMatch(/\blazy\(|<Suspense\b/);
  // The root layout starts the load once a session is known. Comments do not count.
  const layout = readFileSync(join(ROOT, 'apps/mobile/app/_layout.tsx'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  expect(layout).toMatch(
    /import \{[^}]*\bpreloadTabsFrame\b[^}]*\} from '\.\.\/src\/shell\/tabs-frame';/,
  );
  expect(layout).toMatch(/\bpreloadTabsFrame\(\);/);
});
