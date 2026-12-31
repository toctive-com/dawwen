// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  APPS,
  bumpFor,
  type Commit,
  commitsSince,
  entriesOf,
  latestRelease,
  nextVersion,
  notesProblems,
  parseCommit,
  readVersion,
  releaseNotes,
  releaseProblem,
  setVersion,
  TODO_AR,
  versionProblem,
} from './release.ts';

const commit = (message: string, sha = 'abcdef0123456789') => {
  const parsed = parseCommit(sha, message);
  if (!parsed) throw new Error(`not a conventional commit: ${message}`);
  return parsed;
};

describe('versions', () => {
  it.each([
    ['1.2.3', 'patch', '1.2.4'],
    ['1.2.3', 'minor', '1.3.0'],
    ['1.2.3', 'major', '2.0.0'],
    // Before 1.0.0 a breaking change raises the minor number.
    ['0.4.1', 'major', '0.5.0'],
    ['0.0.0', 'patch', '0.0.1'],
  ] as const)('%s with a %s bump is %s', (current, bump, next) => {
    expect(nextVersion(current, bump)).toBe(next);
  });

  it('refuses a version that is not X.Y.Z', () => {
    expect(() => nextVersion('1.2', 'patch')).toThrow('not a release version');
    expect(() => nextVersion('1.2.3-beta.1', 'patch')).toThrow('not a release version');
    expect(() => nextVersion('01.2.3', 'patch')).toThrow('not a release version');
  });

  it('takes the bump of the largest change', () => {
    expect(bumpFor([commit('docs: x'), commit('chore: y')])).toBeUndefined();
    expect(bumpFor([commit('docs: x'), commit('perf(mobile): y')])).toBe('patch');
    expect(bumpFor([commit('fix: x'), commit('feat(core): y')])).toBe('minor');
    expect(bumpFor([commit('feat: x'), commit('refactor(api)!: y')])).toBe('major');
    expect(bumpFor([commit('fix: x\n\nBREAKING CHANGE: the old link is gone')])).toBe('major');
  });

  it('finds the newest release of each app, hotfix tags included for the server', () => {
    const tags = [
      'v0.9.0',
      'hotfix-v0.10.1',
      'v0.10.0',
      'desktop-v2.0.0',
      'v0.10.0-rc.1',
      'mobile-v1.0.0',
      '',
    ];
    expect(latestRelease(APPS.server, tags)).toEqual({ tag: 'hotfix-v0.10.1', version: '0.10.1' });
    expect(latestRelease(APPS.desktop, tags)).toEqual({ tag: 'desktop-v2.0.0', version: '2.0.0' });
    expect(latestRelease(APPS.mobile, ['v1.0.0'])).toBeUndefined();
  });

  it('wants the version of the app to be the one of its newest tag, merged or not', () => {
    expect(versionProblem(APPS.server, '0.0.0', [])).toBeUndefined();
    expect(versionProblem(APPS.server, '1.2.0', ['v1.2.0', 'desktop-v3.0.0'])).toBeUndefined();
    // --write ran twice, or its version was never tagged.
    expect(versionProblem(APPS.mobile, '0.1.0', [])).toBe(
      "the app's files say 0.1.0, but it has no tag yet: tag that version, or set the files back to 0.0.0",
    );
    expect(versionProblem(APPS.server, '1.3.0', ['v1.2.0'])).toBe(
      "the app's files say 1.3.0, but its newest tag is v1.2.0: tag the version that was written, or set the files back",
    );
    // A hotfix that is not merged back into main.
    expect(versionProblem(APPS.server, '1.2.0', ['v1.2.0', 'hotfix-v1.2.1'])).toBe(
      "the app's files say 1.2.0, but its newest tag is hotfix-v1.2.1: merge that release back first",
    );
  });

  it('refuses a release version that exists under any prefix of the app or is not above its newest tag', () => {
    const tags = ['v1.2.0', 'hotfix-v1.2.1', 'desktop-v1.3.0'];
    expect(releaseProblem(APPS.server, '1.2.1', tags)).toBe(
      '1.2.1 is released already as hotfix-v1.2.1',
    );
    expect(releaseProblem(APPS.server, '1.1.9', tags)).toBe(
      '1.1.9 is not above the newest release hotfix-v1.2.1',
    );
    expect(releaseProblem(APPS.server, '1.3.0', tags)).toBeUndefined();
    expect(releaseProblem(APPS.desktop, '1.3.0', tags)).toBe(
      '1.3.0 is released already as desktop-v1.3.0',
    );
    expect(releaseProblem(APPS.mobile, '0.1.0', tags)).toBeUndefined();
  });

  it('sets the version in package.json and app.config.ts', () => {
    expect(
      setVersion(
        '{\n  "name": "a",\n  "version": "0.0.0",\n  "x": "1"\n}',
        'package.json',
        '1.2.0',
      ),
    ).toBe('{\n  "name": "a",\n  "version": "1.2.0",\n  "x": "1"\n}');
    expect(setVersion("  slug: 'dawwen',\n  version: '0.0.0',\n", 'app.config.ts', '1.2.0')).toBe(
      "  slug: 'dawwen',\n  version: '1.2.0',\n",
    );
    expect(() => setVersion('{}', 'package.json', '1.0.0')).toThrow('no version to set');
  });

  it('reads one version per app, and the mobile app config agrees with its package.json', () => {
    const root = resolve(import.meta.dirname, '../..');
    for (const app of ['server', 'mobile', 'desktop'] as const) {
      expect(readVersion(root, app)).toMatch(/^\d+\.\d+\.\d+$/);
    }
    const config = readFileSync(join(root, 'apps/mobile/app.config.ts'), 'utf8');
    expect(config).toContain(`version: '${readVersion(root, 'mobile')}'`);
  });
});

describe('commits', () => {
  it('reads type, scope, subject, breaking and the note trailers', () => {
    expect(
      commit(
        'feat(mobile)!: record from the lock screen\n\nMore.\n\nRelease-Note-ar: سجّل من غير ما تفتح الموبايل\nRelease-Note-en: Record without unlocking',
      ),
    ).toEqual<Commit>({
      sha: 'abcdef0123456789',
      type: 'feat',
      scope: 'mobile',
      subject: 'record from the lock screen',
      breaking: true,
      note: { ar: 'سجّل من غير ما تفتح الموبايل', en: 'Record without unlocking', skip: false },
    });
    expect(commit('fix: x\n\nrelease-note: Skip').note.skip).toBe(true);
  });

  it('reads a note trailer over its continuation lines, which start with white space', () => {
    const parsed = commit(
      [
        'feat(mobile): record from the lock screen',
        '',
        'Release-Note-ar: بقيت تقدر تسجّل فكرتك من شاشة القفل على طول، من غير ما تفتح',
        '  الموبايل ولا التطبيق',
        'Release-Note-en: You can record from the lock screen,',
        '\twithout unlocking the phone',
        'Refs: T1.4-07',
        '  not part of a note',
      ].join('\n'),
    );
    expect(parsed.note).toEqual({
      ar: 'بقيت تقدر تسجّل فكرتك من شاشة القفل على طول، من غير ما تفتح الموبايل ولا التطبيق',
      en: 'You can record from the lock screen, without unlocking the phone',
      skip: false,
    });
  });

  it('ignores messages that are not Conventional Commits', () => {
    expect(parseCommit('a', 'Merge pull request #1 from x/y')).toBeUndefined();
    expect(parseCommit('a', 'feat:missing space')).toBeUndefined();
    expect(parseCommit('a', 'Feat: capital type')).toBeUndefined();
  });
});

describe('release notes', () => {
  const commits = [
    commit('feat(mobile): add the notification inbox', '1111111aaaa'),
    commit('fix(core): keep relative dates in the future', '2222222bbbb'),
    commit('perf(mobile): cut the first route', '3333333cccc'),
    commit('refactor(core): move types', '4444444dddd'),
    commit('test(db): fail on a missing key', '5555555eeee'),
    commit('docs: describe the commands', '6666666ffff'),
    commit('fix(ci): retry the cache', '7777777aaaa'),
    commit('feat(e2e): new fixture', '8888888bbbb'),
    commit('fix(worker): x\n\nRelease-Note: skip', '9999999cccc'),
    commit(
      'chore(mobile): y\n\nRelease-Note-ar: الويدجت بقت أسرع\nRelease-Note-en: The widget is faster',
      'aaaaaaadddd',
    ),
    commit('feat(sync)!: drop the v0 upload route', 'bbbbbbbeeee'),
  ];

  it('always keeps a breaking change, whatever its scope or trailers', () => {
    const breaking = [
      commit('feat(deps)!: need iOS 17', 'ccccccc1111'),
      commit('fix(ci): y\n\nBREAKING CHANGE: z\nRelease-Note: skip', 'ddddddd2222'),
    ];
    expect(entriesOf(breaking).map(({ section, sha }) => [section, sha])).toEqual([
      ['breaking', 'ccccccc'],
      ['breaking', 'ddddddd'],
    ]);
    const notes = releaseNotes({
      app: 'mobile',
      version: '2.0.0',
      date: '2027-01-15',
      commits: breaking,
    });
    expect(notes).not.toContain('Small internal improvements');
    expect(notes).toContain('- Need iOS 17 <!-- ccccccc -->');
  });

  it('keeps the commits users notice, in their sections', () => {
    expect(entriesOf(commits).map(({ section, sha }) => [section, sha])).toEqual([
      ['new', '1111111'],
      ['fixes', '2222222'],
      ['fixes', '3333333'],
      ['fixes', 'aaaaaaa'],
      ['breaking', 'bbbbbbb'],
    ]);
  });

  it('writes Arabic first and English second, and marks the entries that need Arabic text', () => {
    const notes = releaseNotes({ app: 'desktop', version: '1.3.0', date: '2027-01-15', commits });
    expect(notes).toMatchInlineSnapshot(`
      "# دوّن لسطح المكتب 1.3.0 · Dawwen for desktop 1.3.0

      <!-- desktop-v1.3.0, 2027-01-15. Draft from \`pnpm release notes desktop\`: edit by hand, then \`pnpm release check\`. -->

      <div dir="rtl" lang="ar">

      ## بالعربي

      ### تغييرات لازم تعرفها

      - TODO(ar): Drop the v0 upload route <!-- bbbbbbb -->

      ### الجديد

      - TODO(ar): Add the notification inbox <!-- 1111111 -->

      ### إصلاحات وتحسينات

      - TODO(ar): Keep relative dates in the future <!-- 2222222 -->
      - TODO(ar): Cut the first route <!-- 3333333 -->
      - الويدجت بقت أسرع <!-- aaaaaaa -->

      </div>

      ## English

      ### Changes to know about

      - Drop the v0 upload route <!-- bbbbbbb -->

      ### New

      - Add the notification inbox <!-- 1111111 -->

      ### Fixes and improvements

      - Keep relative dates in the future <!-- 2222222 -->
      - Cut the first route <!-- 3333333 -->
      - The widget is faster <!-- aaaaaaa -->
      "
    `);
    expect(notesProblems(notes)).toEqual([
      'line 11: write the Arabic text',
      'line 15: write the Arabic text',
      'line 19: write the Arabic text',
      'line 20: write the Arabic text',
    ]);
  });

  it('says so when nothing reaches the user, and is then ready as it is', () => {
    const notes = releaseNotes({
      app: 'server',
      version: '0.1.1',
      date: '2027-01-15',
      commits: [commit('refactor(core): move types')],
    });
    expect(notes).toContain('تحسينات صغيرة من جوه، مفيش حاجة جديدة هتلاحظها.');
    expect(notes).toContain('Small internal improvements; nothing you will notice.');
    expect(notes).toContain('<!-- v0.1.1, 2027-01-15.');
    expect(notesProblems(notes)).toEqual([]);
  });

  it('is not ready without both parts', () => {
    expect(notesProblems('# x\n\n## English\n\n- a\n')).toEqual([
      'the part "## بالعربي" is missing',
    ]);
  });

  it(`marks with ${TODO_AR} only the entries whose commit gave no Arabic text`, () => {
    const [entry] = entriesOf([commit('fix: y\n\nRelease-Note-en: Better')]);
    expect(entry).toMatchObject({ ar: `${TODO_AR} Better`, en: 'Better' });
  });
});

describe('commits of an app in a repository', () => {
  let root: string | undefined;
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it('takes the commits since the last tag of the app, only on its paths, without merges', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-'));
    root = dir;
    const run = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: dir,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 'Test',
          GIT_AUTHOR_EMAIL: 'test@example.com',
          GIT_COMMITTER_NAME: 'Test',
          GIT_COMMITTER_EMAIL: 'test@example.com',
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_NOSYSTEM: '1',
        },
      });
    const change = (path: string, message: string) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), message);
      run('add', '.');
      run('commit', '--quiet', '--message', message);
    };
    run('init', '--quiet', '--initial-branch', 'main');
    change('apps/desktop/a.txt', 'feat(desktop): old feature');
    run('tag', 'desktop-v1.0.0');
    run('tag', 'v3.0.0');
    change('apps/desktop/b.txt', 'fix(desktop): a fix');
    change('apps/api/c.txt', 'feat(api): server only');
    change('packages/core/d.txt', 'feat(core): shared');
    change('apps/desktop/e.txt', 'Update readme');
    run('checkout', '--quiet', '-b', 'side');
    change('apps/desktop/f.txt', 'perf(desktop): from a branch');
    run('checkout', '--quiet', 'main');
    run('merge', '--quiet', '--no-ff', '--message', 'Merge branch side', 'side');

    expect(commitsSince(dir, 'desktop').map((c) => c.subject)).toEqual([
      'a fix',
      'shared',
      'from a branch',
    ]);
    // Before the first tag the whole history is no release note: a starting point is required.
    expect(() => commitsSince(dir, 'mobile')).toThrow(
      'mobile has no release tag yet: pass --since <ref>',
    );
    expect(commitsSince(dir, 'mobile', 'desktop-v1.0.0').map((c) => c.subject)).toEqual(['shared']);
    expect(commitsSince(dir, 'desktop', 'HEAD~2').map((c) => c.subject)).toEqual(['from a branch']);
    expect(commitsSince(dir, 'server').map((c) => c.subject)).toEqual(['server only', 'shared']);
  });
});
