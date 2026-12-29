// SPDX-License-Identifier: AGPL-3.0-only
// The modules that the web build swaps in to keep its first route small (metro/first-route.js, T0.7-19), and the
// stand-ins themselves: each must still give its importer everything it uses.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parsePhoneNumberFromString as library } from 'libphonenumber-js';
import { z } from 'zod';
import { firstRouteFile as resolve, type Places, standIns } from '../metro/first-route';
import { parsePhoneNumberFromString } from '../src/phone-numbers';
import * as zodLocales from '../src/zod-locales';

const ROOT = join(__dirname, '../../..');
/** Where Zod's own modules lie: pnpm puts the package under node_modules/.pnpm/zod@<version>/node_modules/zod. */
const ZOD = join(ROOT, 'node_modules/.pnpm/zod@4.0.0/node_modules/zod/v4');
const CORE_PHONE = join(ROOT, 'packages/core/dist/phone.js');
const PLACES: Places = {
  src: join(ROOT, 'apps/mobile/src'),
  phoneLibrary: dirname(require.resolve('libphonenumber-js/package.json')),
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
