// SPDX-License-Identifier: AGPL-3.0-only
// Writes what the route registry of packages/core decides outside the app (E4 F4.7 Behavior 2, T4.7-01): the deep-link
// table of docs/navigation.md and the iOS app-link paths of infra/web/well-known/apple-app-site-association. The Android
// paths are in apps/mobile/app.config.ts, which reads the registry itself. With --check it fails on drift instead.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { appLinkPaths, deepLinkTable, type Destination, destinations, tabOf } from '@dawwen/core';

const ROOT = resolve(import.meta.dirname, '../..');
export const DOC = 'docs/navigation.md';
export const AASA = 'infra/web/well-known/apple-app-site-association';
const START = '<!-- route-map:start (pnpm route-map) -->';
const END = '<!-- route-map:end -->';

function phoneOf(d: Destination, all: readonly Destination[]): string {
  const entry = d.phoneEntry;
  if (entry.kind === 'tab') return `Tab ${String(entry.position)}`;
  if (entry.kind === 'me') return `أنا → ${entry.group}`;
  if (entry.kind === 'header') return 'Header of every tab';
  return `From ${entry.parent} (tab ${tabOf(all, d.id) ?? '—'})`;
}

/** The Markdown table between the markers of docs/navigation.md. */
export function renderTable(all: readonly Destination[]): string {
  const byId = new Map(all.map((d) => [d.id, d]));
  const rows = deepLinkTable(all).map((row) => {
    const d = byId.get(row.id) as Destination;
    const sidebar = d.sidebar ? `${d.sidebar.section} ${String(d.sidebar.order)}` : '—';
    const cells = [
      `\`${row.id}\``,
      `\`${row.deepLink}\``,
      phoneOf(d, all),
      sidebar,
      `${row.owner} (${row.milestone})`,
    ];
    return `| ${cells.map((cell) => cell.replaceAll('|', '\\|')).join(' | ')} |`;
  });
  return [
    '| Route id | Deep link (also `https://dawwen.toctive.com` + path) | Phone entry | Sidebar | Owner |',
    '|---|---|---|---|---|',
    ...rows,
  ].join('\n');
}

export function withTable(doc: string, table: string): string {
  const start = doc.indexOf(START);
  const end = doc.indexOf(END);
  if (start === -1 || end < start) throw new Error(`${DOC} has no ${START} … ${END} markers`);
  return `${doc.slice(0, start + START.length)}\n\n${table}\n\n${doc.slice(end)}`;
}

/** The `components` line of the AASA template, one object per path. */
export function withComponents(template: string, paths: readonly string[]): string {
  const components = paths.map((path) => `{ "/": ${JSON.stringify(path)} }`).join(', ');
  const line = /"components": \[[^\]]*\]/;
  if (!line.test(template)) throw new Error(`${AASA} has no "components" list`);
  return template.replace(line, `"components": [${components}]`);
}

function main(check: boolean): void {
  const all = destinations();
  const targets = [
    { path: DOC, make: (text: string) => withTable(text, renderTable(all)) },
    { path: AASA, make: (text: string) => withComponents(text, appLinkPaths(all)) },
  ];
  const stale: string[] = [];
  for (const { path, make } of targets) {
    const file = join(ROOT, path);
    const before = readFileSync(file, 'utf8');
    const after = make(before);
    if (before === after) continue;
    if (check) stale.push(path);
    else writeFileSync(file, after);
  }
  if (stale.length > 0) {
    console.error(
      `Out of date with the route registry: ${stale.join(', ')}. Run \`pnpm route-map\`.`,
    );
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.includes('--check'));
}
