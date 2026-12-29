// SPDX-License-Identifier: AGPL-3.0-only
// Versions and bilingual release notes (E0 F0.7 "Versioning & notes", T0.7-11, docs/release.md). Each app has its own
// semver version and tag; the next version and a draft of the notes in Arabic and English come from the Conventional
// Commits since the app's last tag. The draft is edited by hand: `check` fails while an entry still waits for its
// Arabic text. Deterministic, no AI.
//
//   pnpm release version <app> [--bump major|minor|patch] [--since <ref>] [--write]
//       the next version; --write sets it in the app's files
//   pnpm release notes <app> [--version X.Y.Z] [--since <ref>] [--write]
//       the draft notes; --write saves docs/releases/<tag>.md
//   --since <ref> starts at a commit other than the last tag; required before an app's first tag
//   pnpm release check [files...]                                      the notes are ready (default: all of docs/releases)
//
// A commit tunes its entry with trailers in its body:
//   Release-Note-ar: <Arabic text>    Release-Note-en: <English text>    Release-Note: skip
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface App {
  /** The tag of a release is the prefix and the version, such as `desktop-v1.2.0`. */
  tagPrefix: string;
  /** Older tags that count as releases of the app too (the server's hotfix tags, D-086). */
  otherTagPrefixes: readonly string[];
  /** Where the version lives; the first file is the source of truth. */
  versionFiles: readonly string[];
  /** The commits that touch these paths go into the app's notes. */
  paths: readonly string[];
  title: { ar: string; en: string };
}

export const APPS = {
  // The web app is part of the server release: its export ships inside the `web` image (docs/release.md).
  server: {
    tagPrefix: 'v',
    otherTagPrefixes: ['hotfix-v'],
    versionFiles: ['apps/api/package.json'],
    paths: [
      'apps/api',
      'apps/worker',
      'apps/sandbox',
      'apps/whatsapp-bridge',
      'apps/mobile',
      'packages',
      'infra',
    ],
    title: { ar: 'دوّن: الخادم وتطبيق الويب', en: 'Dawwen server and web app' },
  },
  mobile: {
    tagPrefix: 'mobile-v',
    otherTagPrefixes: [],
    versionFiles: ['apps/mobile/package.json', 'apps/mobile/app.config.ts'],
    paths: ['apps/mobile', 'packages'],
    title: { ar: 'دوّن للموبايل', en: 'Dawwen for mobile' },
  },
  desktop: {
    tagPrefix: 'desktop-v',
    otherTagPrefixes: [],
    // tauri.conf.json reads the version from this file.
    versionFiles: ['apps/desktop/package.json'],
    paths: ['apps/desktop', 'apps/mobile', 'packages'],
    title: { ar: 'دوّن لسطح المكتب', en: 'Dawwen for desktop' },
  },
} as const satisfies Record<string, App>;

export type AppName = keyof typeof APPS;

export const isAppName = (name: string | undefined): name is AppName =>
  name !== undefined && Object.hasOwn(APPS, name);

// --- Versions ---------------------------------------------------------------------------------------------------------

export type Bump = 'major' | 'minor' | 'patch';

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function parseVersion(version: string): [number, number, number] {
  const match = SEMVER.exec(version);
  if (!match) throw new Error(`${version}: not a release version X.Y.Z`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareVersions(a: string, b: string): number {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** The version after `current`. Before 1.0.0 a breaking change raises the minor number, as semver allows for 0.x. */
export function nextVersion(current: string, bump: Bump): string {
  const [major, minor, patch] = parseVersion(current);
  if (bump === 'major' && major > 0) return `${String(major + 1)}.0.0`;
  if (bump === 'patch') return `${String(major)}.${String(minor)}.${String(patch + 1)}`;
  return `${String(major)}.${String(minor + 1)}.0`;
}

/** The newest release of an app among `tags`, or undefined when it has none. */
export function latestRelease(
  app: App,
  tags: readonly string[],
): { tag: string; version: string } | undefined {
  const releases = tags.flatMap((tag) => {
    const prefix = [app.tagPrefix, ...app.otherTagPrefixes].find((p) => tag.startsWith(p));
    const version = prefix === undefined ? '' : tag.slice(prefix.length);
    return SEMVER.test(version) ? [{ tag, version }] : [];
  });
  return releases.sort((a, b) => compareVersions(a.version, b.version)).at(-1);
}

/**
 * Why the app's version cannot be the base of a new release, or undefined when it can. The version in the app's files
 * must be the one of its newest tag (0.0.0 before the first), counting every tag of the app, merged or not: a hotfix
 * tag that is not merged back, or a version written by `--write` and not tagged yet, would otherwise give a version
 * that exists already or skips one.
 */
export function versionProblem(
  app: App,
  current: string,
  tags: readonly string[],
): string | undefined {
  const latest = latestRelease(app, tags);
  const expected = latest?.version ?? '0.0.0';
  if (current === expected) return undefined;
  return latest
    ? `the app's files say ${current}, but its newest tag is ${latest.tag}: ` +
        (compareVersions(current, expected) > 0
          ? 'tag the version that was written, or set the files back'
          : 'merge that release back first')
    : `the app's files say ${current}, but it has no tag yet: tag that version, or set the files back to 0.0.0`;
}

/** Why `version` cannot be released, or undefined when it is above every tag of the app. */
export function releaseProblem(
  app: App,
  version: string,
  tags: readonly string[],
): string | undefined {
  const latest = latestRelease(app, tags);
  if (!latest || compareVersions(version, latest.version) > 0) return undefined;
  const same = tags.find((tag) =>
    [app.tagPrefix, ...app.otherTagPrefixes].some((prefix) => tag === `${prefix}${version}`),
  );
  return same
    ? `${version} is released already as ${same}`
    : `${version} is not above the newest release ${latest.tag}`;
}

// --- Commits ----------------------------------------------------------------------------------------------------------

export interface Commit {
  sha: string;
  type: string;
  scope: string | undefined;
  subject: string;
  breaking: boolean;
  /** Release-Note-* trailers. */
  note: { ar?: string; en?: string; skip: boolean };
}

const HEADER = /^(?<type>[a-z]+)(?:\((?<scope>[^()\s]+)\))?(?<bang>!)?: (?<subject>\S.*)$/;
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE: /m;

/** A commit message as Conventional Commits reads it, or undefined when its header does not follow them. */
export function parseCommit(sha: string, message: string): Commit | undefined {
  const [header = '', ...body] = message.trim().split('\n');
  const match = HEADER.exec(header.trim());
  if (!match?.groups) return undefined;
  const { type = '', scope, bang, subject = '' } = match.groups;
  // A trailer may go on over the next lines that start with white space, as git trailers do: commitlint keeps body
  // lines under 100 characters, so a longer note wraps.
  const trailer = (name: string) => {
    const start = body.findIndex((l) => l.toLowerCase().startsWith(`${name.toLowerCase()}:`));
    if (start === -1) return undefined;
    const parts = [body[start]?.slice(name.length + 1) ?? ''];
    for (const line of body.slice(start + 1)) {
      if (!/^\s+\S/.test(line)) break;
      parts.push(line);
    }
    const value = parts
      .map((part) => part.trim())
      .join(' ')
      .trim();
    return value === '' ? undefined : value;
  };
  const ar = trailer('Release-Note-ar');
  const en = trailer('Release-Note-en');
  return {
    sha,
    type,
    scope,
    subject: subject.trim(),
    breaking: bang === '!' || BREAKING_FOOTER.test(body.join('\n')),
    note: {
      ...(ar !== undefined && { ar }),
      ...(en !== undefined && { en }),
      skip: trailer('Release-Note')?.toLowerCase() === 'skip',
    },
  };
}

/** The smallest bump that covers the commits, or undefined when none of them changes what users get. */
export function bumpFor(commits: readonly Commit[]): Bump | undefined {
  if (commits.some((c) => c.breaking)) return 'major';
  if (commits.some((c) => c.type === 'feat')) return 'minor';
  if (commits.some((c) => c.type === 'fix' || c.type === 'perf')) return 'patch';
  return undefined;
}

// --- Notes ------------------------------------------------------------------------------------------------------------

/** The mark of an entry whose Arabic text is still the English subject; `check` fails while one is left. */
export const TODO_AR = 'TODO(ar):';

/** Scopes whose commits never reach the user, whatever their type. */
const INTERNAL_SCOPES = new Set(['ci', 'deps', 'dev', 'e2e', 'plan', 'release', 'test']);

type SectionKey = 'breaking' | 'new' | 'fixes';

/** Light Egyptian for the conversational lines, clear headings (D-061). */
const SECTIONS: Record<SectionKey, { ar: string; en: string }> = {
  breaking: { ar: 'تغييرات لازم تعرفها', en: 'Changes to know about' },
  new: { ar: 'الجديد', en: 'New' },
  fixes: { ar: 'إصلاحات وتحسينات', en: 'Fixes and improvements' },
};

const NOTHING = {
  ar: 'تحسينات صغيرة من جوه، مفيش حاجة جديدة هتلاحظها.',
  en: 'Small internal improvements; nothing you will notice.',
};

export interface Entry {
  section: SectionKey;
  sha: string;
  ar: string;
  en: string;
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The commits users would notice, in their sections. A commit with its own note text is always in. */
export function entriesOf(commits: readonly Commit[]): Entry[] {
  return commits.flatMap((commit): Entry[] => {
    // A breaking change is always in the notes, whatever its scope or trailers say.
    if (commit.note.skip && !commit.breaking) return [];
    const explicit = commit.note.ar !== undefined || commit.note.en !== undefined;
    const userFacing = ['feat', 'fix', 'perf'].includes(commit.type) || commit.breaking;
    const internal = !commit.breaking && INTERNAL_SCOPES.has(commit.scope ?? '');
    if (!explicit && (!userFacing || internal)) return [];
    const en = commit.note.en ?? sentence(commit.subject);
    return [
      {
        section: commit.breaking ? 'breaking' : commit.type === 'feat' ? 'new' : 'fixes',
        sha: commit.sha.slice(0, 7),
        ar: commit.note.ar ?? `${TODO_AR} ${en}`,
        en,
      },
    ];
  });
}

export interface NotesInput {
  app: AppName;
  version: string;
  /** YYYY-MM-DD */
  date: string;
  /** Oldest first. */
  commits: readonly Commit[];
}

/** The draft notes of a release: Arabic first, then English, each entry tagged with its commit for the editor. */
export function releaseNotes({ app, version, date, commits }: NotesInput): string {
  const { title, tagPrefix } = APPS[app];
  const entries = entriesOf(commits);
  const part = (language: 'ar' | 'en') => {
    if (entries.length === 0) return [NOTHING[language], ''];
    return (Object.keys(SECTIONS) as SectionKey[]).flatMap((key) => {
      const lines = entries
        .filter((entry) => entry.section === key)
        .map((entry) => `- ${entry[language]} <!-- ${entry.sha} -->`);
      return lines.length === 0 ? [] : [`### ${SECTIONS[key][language]}`, '', ...lines, ''];
    });
  };
  return [
    `# ${title.ar} ${version} · ${title.en} ${version}`,
    '',
    `<!-- ${tagPrefix}${version}, ${date}. Draft from \`pnpm release notes ${app}\`: edit by hand, then \`pnpm release check\`. -->`,
    '',
    '<div dir="rtl" lang="ar">',
    '',
    '## بالعربي',
    '',
    ...part('ar'),
    '</div>',
    '',
    '## English',
    '',
    ...part('en'),
  ].join('\n');
}

/** What keeps a notes file from being published: entries without Arabic text, and an empty part. */
export function notesProblems(text: string): string[] {
  const problems = text
    .split('\n')
    .flatMap((line, index) =>
      line.includes(TODO_AR) ? [`line ${String(index + 1)}: write the Arabic text`] : [],
    );
  for (const heading of ['## بالعربي', '## English']) {
    if (!text.includes(heading)) problems.push(`the part "${heading}" is missing`);
  }
  return problems;
}

// --- Repository -------------------------------------------------------------------------------------------------------

export const NOTES_DIR = 'docs/releases';

const git = (root: string, args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

export function readVersion(root: string, app: AppName): string {
  const [source = ''] = APPS[app].versionFiles;
  const { version } = JSON.parse(readFileSync(join(root, source), 'utf8')) as { version: string };
  parseVersion(version);
  return version;
}

/** Sets the version in every file of the app: `"version"` in package.json, `version:` in app.config.ts. */
export function setVersion(text: string, file: string, version: string): string {
  const pattern = file.endsWith('.json')
    ? /^(\s*"version":\s*")[^"]*(")/m
    : /^(\s*version:\s*')[^']*(')/m;
  if (!pattern.test(text)) throw new Error(`${file}: no version to set`);
  return text.replace(pattern, `$1${version}$2`);
}

export const allTags = (root: string) => git(root, ['tag']).split('\n').filter(Boolean);

/**
 * The commits of an app since `since`, or else since its last release, oldest first. Before the first release there
 * is no such tag, and the whole history (the scaffolding of M0 included) is no release note: `since` is then required.
 */
export function commitsSince(root: string, app: AppName, since?: string): Commit[] {
  const latest = latestRelease(APPS[app], git(root, ['tag', '--merged', 'HEAD']).split('\n'));
  const base = since ?? latest?.tag;
  if (base === undefined) {
    throw new Error(
      `${app} has no release tag yet: pass --since <ref>, the commit the first release starts after`,
    );
  }
  const range = [`${base}..HEAD`];
  const log = git(root, [
    'log',
    '--no-merges',
    '--reverse',
    '--topo-order',
    '--format=%H%x1f%B%x1e',
    ...range,
    '--',
    ...APPS[app].paths,
  ]);
  return log.split('\x1e').flatMap((record) => {
    const [sha = '', message = ''] = record.trim().split('\x1f');
    const commit = sha === '' ? undefined : parseCommit(sha, message);
    return commit ? [commit] : [];
  });
}

function flag(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

function main(args: string[]): void {
  const root = resolve(import.meta.dirname, '../..');
  const [command, appName] = args;
  const fail = (message: string, code = 1) => {
    console.error(message);
    process.exitCode = code;
  };

  if (command === 'check') {
    const files = args.slice(1);
    const dir = join(root, NOTES_DIR);
    const targets =
      files.length > 0
        ? files
        : existsSync(dir)
          ? readdirSync(dir)
              .filter((name) => name.endsWith('.md') && name !== 'README.md')
              .map((name) => join(NOTES_DIR, name))
          : [];
    for (const file of targets) {
      for (const problem of notesProblems(readFileSync(resolve(root, file), 'utf8'))) {
        fail(`${file}: ${problem}`);
      }
    }
    return;
  }

  if ((command !== 'version' && command !== 'notes') || !isAppName(appName)) {
    fail(
      `Usage: pnpm release version <${Object.keys(APPS).join('|')}> [--bump major|minor|patch] [--since <ref>] [--write]\n` +
        '       pnpm release notes <app> [--version X.Y.Z] [--since <ref>] [--write]\n' +
        '       pnpm release check [files...]',
      2,
    );
    return;
  }
  const app = APPS[appName];
  const tags = allTags(root);
  let commits: Commit[];
  try {
    commits = commitsSince(root, appName, flag(args, '--since'));
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    return;
  }
  const forced = flag(args, '--bump');
  if (forced !== undefined && !['major', 'minor', 'patch'].includes(forced)) {
    fail(`--bump ${forced}: use major, minor or patch`, 2);
    return;
  }
  const bump = (forced as Bump | undefined) ?? bumpFor(commits);

  if (command === 'version') {
    if (bump === undefined) {
      fail(
        `${appName}: no feat, fix, perf or breaking commit since the last release; pass --bump to release anyway`,
      );
      return;
    }
    const current = readVersion(root, appName);
    const problem = versionProblem(app, current, tags);
    if (problem !== undefined) {
      fail(`${appName}: ${problem}`);
      return;
    }
    const version = nextVersion(current, bump);
    const clash = releaseProblem(app, version, tags);
    if (clash !== undefined) {
      fail(`${appName}: ${clash}`);
      return;
    }
    if (args.includes('--write')) {
      for (const file of app.versionFiles) {
        const path = join(root, file);
        writeFileSync(path, setVersion(readFileSync(path, 'utf8'), file, version));
      }
    }
    console.log(`${app.tagPrefix}${version}`);
    return;
  }

  const version = flag(args, '--version') ?? readVersion(root, appName);
  parseVersion(version);
  const clash = releaseProblem(app, version, tags);
  if (clash !== undefined) {
    fail(`${appName}: ${clash}; run \`pnpm release version ${appName} --write\` first`);
    return;
  }
  const notes = releaseNotes({
    app: appName,
    version,
    date: new Date().toISOString().slice(0, 10),
    commits,
  });
  if (!args.includes('--write')) {
    process.stdout.write(notes);
    return;
  }
  const file = join(root, NOTES_DIR, `${app.tagPrefix}${version}.md`);
  if (existsSync(file)) {
    fail(`${file}: exists already; edit it by hand`);
    return;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, notes);
  console.log(file);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
