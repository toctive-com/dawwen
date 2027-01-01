// SPDX-License-Identifier: AGPL-3.0-only
// `pnpm --filter @dawwen/mobile parity:hermes` (T2.4-08, F2.4 AC1): the F2.4 table tests inside Hermes, the engine of
// the app. The cases are bundled with the app's Intl set-up (hermes-table-entry.ts), compiled by React Native's Babel
// preset for Hermes as Metro would, and run by the Hermes CLI that `HERMES_BIN` names (CI builds it from the Hermes
// tag React Native pins, `react-native/sdks/.hermesv1version`). The same bundle also runs in Node, so only the engine
// differs; both must pass every case.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

/** The part of `@babel/core` used here; it comes with Expo's preset, not as a dependency of the app. */
interface Babel {
  transformSync(code: string, options: Record<string, unknown>): { code?: string | null } | null;
}

interface TableReport {
  total: number;
  failures: { rule: string; title: string; problems: string[] }[];
}

const here = import.meta.dirname;
const out = join(here, '..', 'build', 'hermes-table.js');
/** F2.4 AC1: at least 300 cases. A smaller report means the bundle lost some. */
const MIN_CASES = 300;

async function bundle(): Promise<string> {
  const { outputFiles } = await build({
    entryPoints: [join(here, 'hermes-table-entry.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    conditions: ['@dawwen/source'],
    // Class static blocks and private fields lowered first: the preset leaves them to the parser, which refuses them.
    target: 'es2020',
    logLevel: 'warning',
  });
  const code = outputFiles[0]?.text ?? '';
  // React Native's own preset, through Expo's, as Metro compiles the app for Hermes.
  const fromExpo = createRequire(createRequire(join(here, '..', 'package.json')).resolve('expo'));
  const fromPreset = createRequire(fromExpo.resolve('babel-preset-expo'));
  const babel = fromPreset('@babel/core') as Babel;
  const compiled = babel.transformSync(code, {
    babelrc: false,
    configFile: false,
    sourceType: 'script',
    presets: [
      [
        fromPreset.resolve('@react-native/babel-preset'),
        { unstable_transformProfile: 'hermes-stable', enableBabelRuntime: false },
      ],
    ],
  });
  if (!compiled?.code) throw new Error('Babel gave no code');
  return compiled.code;
}

/** The report line among what the engine printed. */
function readReport(output: string, engine: string): TableReport {
  const line = output
    .trim()
    .split('\n')
    .reverse()
    .find((text) => text.startsWith('{"total"'));
  if (!line) throw new Error(`${engine} printed no report:\n${output}`);
  return JSON.parse(line) as TableReport;
}

function inNode(code: string): TableReport {
  let printed = '';
  runInNewContext(code, {
    console: { log: (text: string) => (printed += `${text}\n`) },
  });
  return readReport(printed, 'Node');
}

function inHermes(code: string, hermes: string): TableReport {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, code);
  // `-w` silences the compiler's warnings about globals the polyfills test for.
  const run = spawnSync(hermes, ['-w', out], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`Hermes exited ${run.status}:\n${run.stderr}${run.stdout}`);
  return readReport(run.stdout, 'Hermes');
}

function check(report: TableReport, engine: string): boolean {
  const ok = report.failures.length === 0 && report.total >= MIN_CASES;
  console.log(
    `${engine}: ${report.total - report.failures.length}/${report.total} table cases pass`,
  );
  for (const { rule, title, problems } of report.failures) {
    console.log(`  ✗ [${rule}] ${title}\n    ${problems.join('\n    ')}`);
  }
  if (report.total < MIN_CASES)
    console.log(`  ✗ only ${report.total} cases, F2.4 AC1 asks ≥ ${MIN_CASES}`);
  return ok;
}

const hermes = process.env['HERMES_BIN'] as string | undefined;
if (!hermes) {
  console.error(
    'Set HERMES_BIN to a Hermes CLI (`hermes`), built from react-native/sdks/.hermesv1version.',
  );
  process.exit(2);
}
const code = await bundle();
const node = check(inNode(code), 'Node');
const engine = check(inHermes(code, hermes), 'Hermes');
process.exit(node && engine ? 0 : 1);
