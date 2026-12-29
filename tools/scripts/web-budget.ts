// SPDX-License-Identifier: AGPL-3.0-only
// `pnpm web:budget` (06-quality §5, T0.7-19): the JavaScript that the first route of the Expo web export loads, gzipped,
// against its budget of 700 kB, and against the same number of the base branch, which may grow by at most 5 % unless the
// pull request has the `budget-waiver` label. Expo names its route chunks by hash and loads them when the router asks,
// so no list of files can say which belong to the first route: Chromium opens `/` of the export and the script counts
// the scripts it fetched. Build the export first (`pnpm exec turbo run build --filter=@dawwen/mobile`).
//
//   pnpm web:budget                                  measure apps/mobile/dist and check the budget
//   pnpm web:budget --base <report.json>             also check the growth over that report
//   pnpm web:budget --dist <dir> --measure-only      measure another export (the base) without checking it
//
// The report goes to apps/mobile/build/web-budget.json (`--out` for another file) and, in CI, to the summary of the job.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join, normalize, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '../..');
const DIST = resolve(ROOT, 'apps/mobile/dist');
const OUT = resolve(ROOT, 'apps/mobile/build/web-budget.json');

/** 06-quality §5: initial JS for the first route, gzip. A kilobyte here is 1,000 bytes. */
export const BUDGET_BYTES = 700_000;
/** 06-quality §5: more growth than this, in percent, in one pull request needs the waiver label. */
export const MAX_GROWTH_PERCENT = 5;
export const WAIVER_LABEL = 'budget-waiver';

export interface Script {
  /** The path in the export, as the browser asked for it: `/_expo/static/js/web/index-<hash>.js`. */
  path: string;
  bytes: number;
  gzip: number;
}

export interface Report {
  scripts: Script[];
  /** The gzipped bytes of every script together. */
  total: number;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

/**
 * The file of the export that answers a path, as Caddy does (infra/web/Caddyfile): the file itself, else `index.html`,
 * because the router in the browser knows the routes. `undefined` for a path that leaves the export.
 */
export function fileFor(dist: string, path: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  const file = normalize(join(dist, decoded));
  if (file !== dist && !file.startsWith(dist + sep)) return undefined;
  return file;
}

/** Serves the export on a free port of localhost, with the fallback to `index.html`. */
export async function serve(dist: string): Promise<{ origin: string; server: Server }> {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    const file = fileFor(dist, path);
    if (file === undefined) {
      response.writeHead(404).end();
      return;
    }
    let body: Buffer;
    let served = file;
    try {
      body = readFileSync(file);
    } catch {
      served = join(dist, 'index.html');
      body = readFileSync(served);
    }
    response.writeHead(200, {
      'content-type': TYPES[extname(served)] ?? 'application/octet-stream',
    });
    response.end(body);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return { origin: `http://127.0.0.1:${port}`, server };
}

/** Sizes the scripts the browser fetched, from the files of the export. Each path counts once. */
export function measureFiles(dist: string, paths: Iterable<string>): Report {
  const scripts = [...new Set(paths)].sort().map((path) => {
    const file = fileFor(dist, path);
    if (file === undefined) throw new Error(`${path} is outside ${dist}`);
    const body = readFileSync(file);
    return { path, bytes: body.length, gzip: gzipSync(body).length };
  });
  return { scripts, total: scripts.reduce((sum, script) => sum + script.gzip, 0) };
}

/** Opens `/` in Chromium and lists the paths of the scripts of the export that it fetched until the network was idle. */
async function scriptsOfFirstRoute(dist: string): Promise<string[]> {
  const { origin, server } = await serve(dist);
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const paths: string[] = [];
    context.on('request', (request) => {
      const url = new URL(request.url());
      if (url.origin === origin && request.resourceType() === 'script') paths.push(url.pathname);
    });
    const page = await context.newPage();
    await page.goto(`${origin}/`, { waitUntil: 'networkidle' });
    // The route a redirect leads to loads its chunk after the first idle moment.
    await page.waitForLoadState('networkidle');
    return paths;
  } finally {
    await browser.close();
    server.close();
  }
}

/** What is wrong with a report: over the budget, or grown by more than 5 % without the waiver. */
export function check(report: Report, base: Report | undefined, waiver: boolean): string[] {
  const problems: string[] = [];
  if (report.scripts.length === 0) {
    problems.push('The first route loaded no script: the export or the measurement is broken.');
  }
  if (report.total > BUDGET_BYTES) {
    problems.push(
      `The first route loads ${kilobytes(report.total)} of gzipped JavaScript; the budget is ${kilobytes(BUDGET_BYTES)}.`,
    );
  }
  if (base !== undefined && base.total > 0) {
    // In whole bytes, so that exactly 5 % is not more than 5 % by a rounding of floating point.
    const tooMuch = (report.total - base.total) * 100 > base.total * MAX_GROWTH_PERCENT;
    if (tooMuch && !waiver) {
      problems.push(
        `The first route grew by ${growth(report, base)} (${kilobytes(base.total)} → ${kilobytes(report.total)}); ` +
          `more than ${MAX_GROWTH_PERCENT} % needs the \`${WAIVER_LABEL}\` label on the pull request.`,
      );
    }
  }
  return problems;
}

export function kilobytes(bytes: number): string {
  return `${(bytes / 1000).toFixed(1)} kB`;
}

function growth(report: Report, base: Report): string {
  return `${((report.total / base.total - 1) * 100).toFixed(1)} %`;
}

/** The report as Markdown, for the log and the summary of the job. */
export function summary(report: Report, base: Report | undefined): string {
  const lines = [
    '### Web: JavaScript of the first route (gzip)',
    '',
    '| Script | Bytes | Gzip |',
    '| --- | ---: | ---: |',
    ...report.scripts.map(
      (script) => `| \`${script.path}\` | ${script.bytes} | ${kilobytes(script.gzip)} |`,
    ),
    `| **Total** | | **${kilobytes(report.total)}** of ${kilobytes(BUDGET_BYTES)} |`,
  ];
  if (base !== undefined) {
    const change = base.total > 0 ? ` (${growth(report, base)})` : '';
    lines.push(
      '',
      `Base branch: ${kilobytes(base.total)}${change}; at most +${MAX_GROWTH_PERCENT} % without the waiver.`,
    );
  }
  return `${lines.join('\n')}\n`;
}

export function readReport(file: string): Report {
  const report = JSON.parse(readFileSync(file, 'utf8')) as Report;
  if (!Array.isArray(report.scripts) || typeof report.total !== 'number') {
    throw new Error(`${file} is not a report of pnpm web:budget`);
  }
  return report;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      dist: { type: 'string', default: DIST },
      out: { type: 'string', default: OUT },
      base: { type: 'string' },
      'measure-only': { type: 'boolean', default: false },
    },
  });
  const dist = resolve(values.dist);
  const report = measureFiles(dist, await scriptsOfFirstRoute(dist));
  mkdirSync(dirname(resolve(values.out)), { recursive: true });
  writeFileSync(resolve(values.out), `${JSON.stringify(report, null, 2)}\n`);

  const base = values.base === undefined ? undefined : readReport(resolve(values.base));
  const text = summary(report, base);
  console.log(text);
  console.log(`Report: ${relative(process.cwd(), resolve(values.out))}`);
  if (values['measure-only']) process.exit(0);

  const problems = check(report, base, process.env['BUDGET_WAIVER'] === 'true');
  const summaryFile = process.env['GITHUB_STEP_SUMMARY'];
  if (summaryFile) {
    appendFileSync(
      summaryFile,
      `${text}\n${problems.map((problem) => `- ❌ ${problem}`).join('\n')}\n`,
    );
  }
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}
