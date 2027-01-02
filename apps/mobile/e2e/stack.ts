// SPDX-License-Identifier: AGPL-3.0-only
// What the tests do to the stack of infra/compose/compose.e2e.yml besides using the app: they add owners with the
// admin command of the API image, read the mails that the API prints in its log, and restart the API, whose sign-in
// limits are kept in memory. Only the Docker CLI: the stack runs the images of production.
import { execFile } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** The container of `api` in the project `dawwen-e2e`. */
const API_CONTAINER = 'dawwen-e2e-api-1';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

const docker = (...args: string[]) =>
  run('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** The container of `powersync` in the project `dawwen-e2e`. */
const POWERSYNC_CONTAINER = 'dawwen-e2e-powersync-1';

/** Waits for the health check of the image, so this needs no certificate of `edge`. */
async function healthy(container: string): Promise<void> {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const { stdout } = await docker('inspect', '--format={{.State.Health.Status}}', container);
    if (stdout.trim() === 'healthy') return;
    await setTimeout(250);
  }
  throw new Error(`${container} is not healthy after a restart`);
}

/** A new API process: no request counted against the limits of one address (20 mails an hour, 10 tries a minute). */
export async function restartApi(): Promise<void> {
  await docker('restart', API_CONTAINER);
  await healthy(API_CONTAINER);
}

/**
 * A new PowerSync process, which reads the keys of the API again. `restartApi` gives the API new keys (development makes
 * them at start), and PowerSync asks for unknown ones only now and then.
 */
export async function restartPowerSync(): Promise<void> {
  await docker('restart', POWERSYNC_CONTAINER);
  await healthy(POWERSYNC_CONTAINER);
}

/**
 * Devices lose PowerSync until `reconnect` is called: their streams break and every new one fails. The browser's
 * `setOffline` cannot do this, because it leaves the open stream of a worker alone.
 */
export async function losePowerSync(): Promise<{ reconnect: () => Promise<void> }> {
  await docker('stop', POWERSYNC_CONTAINER);
  return {
    reconnect: async () => {
      await docker('start', POWERSYNC_CONTAINER);
      await healthy(POWERSYNC_CONTAINER);
    },
  };
}

/** The owner of a new tenant, through the command the operator runs on the server (`admin:bootstrap`). */
export async function addOwner(email: string, locale: 'ar' | 'en'): Promise<void> {
  const command = ['dist/cli.js', 'admin:bootstrap', `--email=${email}`, `--locale=${locale}`];
  await docker('exec', API_CONTAINER, '/nodejs/bin/node', ...command, '--timezone=Africa/Cairo');
}

/** Development prints every mail as `--- Email to <to>: <subject>`, the text and `---` (createConsoleMailer). */
const MAIL = /^--- Email to (\S+): ([^\n]*)\n([\s\S]*?)---$/gm;

/** The mails the API sent to `to`, oldest first. */
export async function mailsTo(to: string): Promise<Mail[]> {
  const { stdout } = await docker('logs', API_CONTAINER);
  return [...stdout.matchAll(MAIL)]
    .map(([, address = '', subject = '', text = '']) => ({ to: address, subject, text }))
    .filter((mail) => mail.to === to);
}

/** The container of `postgres` in the project `dawwen-e2e`. */
const POSTGRES_CONTAINER = 'dawwen-e2e-postgres-1';

/** Runs one statement in the database of the stack, as the operator would. Only values that this file checks reach it. */
async function psql(sql: string): Promise<string> {
  const { stdout } = await docker(
    'exec',
    POSTGRES_CONTAINER,
    'psql',
    '--username=postgres',
    '--dbname=dawwen',
    '--no-align',
    '--tuples-only',
    `--command=${sql}`,
  );
  return stdout.trim();
}

/** `email` as an SQL literal, once it is certain to be an address that the tests made up. */
function addressOfTests(email: string): string {
  if (!/^[\w.+-]+@example\.com$/.test(email)) throw new Error('Not an address of the tests');
  return `'${email}'`;
}

/** The condition for the row of the owner of `email`. */
function rowOfOwner(email: string): string {
  return `user_id = (SELECT id FROM users WHERE email = ${addressOfTests(email)})`;
}

/**
 * Changes the settings of the owner of `email` like another device would, straight in Postgres, from where PowerSync
 * streams them to every signed-in device.
 */
export async function changeSettings(
  email: string,
  { theme, locale }: { theme: 'light' | 'dark' | 'system'; locale: 'ar' | 'en' },
): Promise<void> {
  const result = await psql(
    `UPDATE user_settings SET theme = '${theme}', locale = '${locale}', updated_at = now() ` +
      `WHERE ${rowOfOwner(email)}`,
  );
  if (result !== 'UPDATE 1') throw new Error(`No settings of ${email}: ${result}`);
}

/**
 * The religious features of the owner of `email` as the F0.9 switches (T0.9-13) or the F4.7 onboarding choice would set
 * them, straight in Postgres: `admin:bootstrap` leaves them unanswered, which is off (D-038). `features` are the
 * `religious_prefs.features` to store; the other values of the group are kept.
 */
export async function setReligiousFeatures(
  email: string,
  { enabled, features = {} }: { enabled: boolean; features?: Record<string, boolean> },
): Promise<void> {
  const patch = JSON.stringify({ v: 1, features });
  if (!/^[\w{}":,]*$/.test(patch)) throw new Error('Not a patch of the tests');
  const result = await psql(
    `UPDATE user_settings SET religious_features_enabled = ${String(enabled)}, ` +
      `religious_prefs = coalesce(religious_prefs, '{}'::jsonb) || '${patch}'::jsonb, updated_at = now() ` +
      `WHERE ${rowOfOwner(email)}`,
  );
  if (result !== 'UPDATE 1') throw new Error(`No settings of ${email}: ${result}`);
}

/** `religious_prefs.prayer_buffer_min.<prayer>` of the owner of `email` on the server: only an upload changes it. */
export async function prayerBufferOnServer(email: string, prayer: string): Promise<string> {
  if (!/^[a-z]+$/.test(prayer)) throw new Error('Not a prayer');
  return psql(
    `SELECT coalesce(religious_prefs->'prayer_buffer_min'->>'${prayer}', '-') FROM user_settings ` +
      `WHERE ${rowOfOwner(email)}`,
  );
}

/** The theme of the owner of `email` that the server has, which only an upload of a device changes. */
export async function themeOnServer(email: string): Promise<string> {
  return psql(`SELECT theme FROM user_settings WHERE ${rowOfOwner(email)}`);
}

/**
 * The Language & region settings of the owner of `email` that the server has (F0.9, T0.9-02), as
 * `timezone|numerals|week_start|day_rollover`: only an upload of a device changes them.
 */
export async function regionOnServer(email: string): Promise<string> {
  return psql(
    "SELECT concat_ws('|', timezone, numerals, coalesce(time_prefs->>'week_start', '-'), " +
      `coalesce(time_prefs->>'day_rollover', '-')) FROM user_settings WHERE ${rowOfOwner(email)}`,
  );
}

/**
 * The stored energy profile of the owner of `email` (F0.9 Workday & energy, T0.9-04): the JSON array of
 * `planning_prefs.energy_profile`, or `-` while the default applies. Only an upload of a device changes it.
 */
export async function energyOnServer(email: string): Promise<string> {
  return psql(
    "SELECT coalesce((planning_prefs->'energy_profile')::text, '-') FROM user_settings " +
      `WHERE ${rowOfOwner(email)}`,
  );
}

/**
 * The own week of each business of the owner of `email` (D-097 per-workspace override), as
 * `name|work_days|work_hours` JSON, `-` for a business that follows the user's week.
 */
export async function workspaceWeeksOnServer(email: string): Promise<string[]> {
  const rows = await psql(
    "SELECT concat_ws('|', name, coalesce(work_days::text, '-'), coalesce(work_hours::text, '-')) " +
      "FROM workspaces WHERE deleted_at IS NULL AND kind = 'business' AND tenant_id = " +
      `(SELECT tenant_id FROM users WHERE email = ${addressOfTests(email)}) ORDER BY sort_key, id`,
  );
  return rows === '' ? [] : rows.split('\n');
}

/**
 * How «دوّن» addresses the owner of `email` on the server (F0.9 Assistant, T0.9-15), as `address_form|address_gender`:
 * `-` for a form never written (the default «إنت») and for an unset gender.
 */
export async function addressOnServer(email: string): Promise<string> {
  return psql(
    "SELECT concat_ws('|', coalesce(ai_prefs->>'address_form', '-'), coalesce(address_gender::text, '-')) " +
      `FROM user_settings WHERE ${rowOfOwner(email)}`,
  );
}

export interface NewWorkspace {
  name: string;
  /**
   * `normalizeArabic(name)`, the key that the server's Repo would write (`name_norm`). Written out, because the browser
   * tests run without a build of the packages.
   */
  nameNorm: string;
  kind: 'business' | 'personal';
  color: string;
  icon: string;
  sortKey: string;
  /** Archived by another device: it stays in the data and leaves the switcher (F4.1 Behavior 6). */
  isArchived?: boolean;
}

/** Names, colours and icons of made-up workspaces: letters, digits, spaces and dashes only, so they fit in SQL as text. */
const PLAIN = /^[\p{L}\p{N} -]+$/u;

/**
 * Adds workspaces to the tenant of the owner of `email` straight in Postgres, as another device would through its
 * commands, until the app can create them itself (F4.1).
 */
export async function addWorkspaces(email: string, workspaces: NewWorkspace[]): Promise<void> {
  const values = workspaces.map(({ name, nameNorm, kind, color, icon, sortKey, isArchived }) => {
    if (![name, nameNorm, kind, color, icon, sortKey].every((value) => PLAIN.test(value))) {
      throw new Error(`Not a workspace of the tests: ${name}`);
    }
    const archived = isArchived ? 'true' : 'false';
    return `('${name}', '${nameNorm}', '${kind}', '${color}', '${icon}', '${sortKey}', ${archived})`;
  });
  const result = await psql(
    'INSERT INTO workspaces (id, tenant_id, name, name_norm, kind, color, icon, sort_key, archived_at, created_by) ' +
      `SELECT gen_random_uuid(), owner.tenant_id, v.name, v.name_norm, v.kind::workspace_kind, ` +
      `v.color::workspace_color, v.icon::workspace_icon, v.sort_key, ` +
      `CASE WHEN v.archived THEN now() END, '{"kind":"system"}' ` +
      `FROM (VALUES ${values.join(', ')}) AS v (name, name_norm, kind, color, icon, sort_key, archived), ` +
      `(SELECT tenant_id FROM users WHERE email = ${addressOfTests(email)}) AS owner`,
  );
  if (result !== `INSERT 0 ${String(workspaces.length)}`) {
    throw new Error(`No workspaces for ${email}: ${result}`);
  }
}

/**
 * The live workspaces of the tenant of the owner of `email` as the server has them, in their order: what the uploads of
 * the app's `workspace.*` commands wrote. One line each: name, colour, icon, the terms of the vocabulary, and whether it
 * is archived.
 */
export async function workspacesOnServer(email: string): Promise<string[]> {
  const rows = await psql(
    "SELECT concat_ws(' | ', name, color, icon, " +
      "(SELECT string_agg(term->>'term', ',') FROM jsonb_array_elements(vocabulary) AS term), " +
      "CASE WHEN archived_at IS NULL THEN 'live' ELSE 'archived' END) " +
      'FROM workspaces WHERE deleted_at IS NULL AND tenant_id = ' +
      `(SELECT tenant_id FROM users WHERE email = ${addressOfTests(email)}) ORDER BY sort_key, id`,
  );
  return rows === '' ? [] : rows.split('\n');
}

/**
 * The made-up people of e2e/people.spec.ts, as another device and the server would have written them: Hassan works in
 * the Personal workspace and is also called "الواد حسن" and "7assan" (the aliases the server keeps, with the
 * `alias_norm` of `aliasNormOf`, written out because the browser tests run without a build of the packages); two open
 * tasks and a done one wait on him; Karim is a supplier with nothing waiting.
 */
export async function addPeople(email: string): Promise<void> {
  const system = `'{"kind":"system"}'`;
  const result = await psql(
    'WITH owner AS (' +
      'SELECT u.tenant_id, w.id AS personal FROM users u JOIN workspaces w ' +
      `ON w.tenant_id = u.tenant_id AND w.kind = 'personal' WHERE u.email = ${addressOfTests(email)}), ` +
      'p AS (INSERT INTO people (id, tenant_id, display_name, name_alt, relationship, created_by) ' +
      `SELECT gen_random_uuid(), owner.tenant_id, v.name, v.alt, v.rel::person_relationship, ${system} ` +
      "FROM owner, (VALUES ('حسن المخزن', 'Hassan', 'staff'), ('كريم الألوميتال', NULL, 'supplier')) " +
      'AS v (name, alt, rel) RETURNING id, tenant_id, display_name), ' +
      'pw AS (INSERT INTO person_workspaces (id, tenant_id, person_id, workspace_id, created_by) ' +
      `SELECT gen_random_uuid(), p.tenant_id, p.id, owner.personal, ${system} FROM p, owner ` +
      "WHERE p.display_name = 'حسن المخزن' RETURNING 1), " +
      'a AS (INSERT INTO entity_aliases (id, tenant_id, entity_type, entity_id, alias, alias_norm, script, source) ' +
      "SELECT gen_random_uuid(), p.tenant_id, 'person'::alias_entity_type, p.id, v.alias, v.norm, " +
      "v.script::alias_script, 'user'::alias_source FROM p JOIN (VALUES " +
      "('حسن المخزن', 'حسن المخزن', 'حسن المخزن', 'arab'), ('حسن المخزن', 'Hassan', 'hasan', 'latn'), " +
      "('حسن المخزن', 'الواد حسن', 'حسن', 'arab'), ('حسن المخزن', '7assan', 'حasan', 'franco'), " +
      "('كريم الألوميتال', 'كريم الألوميتال', 'كريم الالوميتال', 'arab')) " +
      'AS v (person, alias, norm, script) ON v.person = p.display_name RETURNING 1), ' +
      'i AS (INSERT INTO items (id, tenant_id, workspace_id, type, title, status, completed_at, sort_key, created_by) ' +
      "SELECT gen_random_uuid(), owner.tenant_id, owner.personal, 'task'::item_type, v.title, " +
      "v.status::item_status, CASE WHEN v.status = 'done' THEN now() END, v.sort_key, " +
      `${system} FROM owner, (VALUES ('استلام الجرد من حسن', 'todo', 'b1'), ` +
      "('فاتورة المخزن', 'waiting', 'b2'), ('جرد الشهر اللي فات', 'done', 'b3')) " +
      'AS v (title, status, sort_key) RETURNING id, tenant_id), ' +
      'ip AS (INSERT INTO item_people (id, tenant_id, item_id, person_id, role) ' +
      "SELECT gen_random_uuid(), i.tenant_id, i.id, p.id, 'waiting_on'::item_person_role FROM i, p " +
      "WHERE p.display_name = 'حسن المخزن' RETURNING 1) " +
      "SELECT concat_ws(',', (SELECT count(*) FROM p), (SELECT count(*) FROM pw), (SELECT count(*) FROM a), " +
      '(SELECT count(*) FROM i), (SELECT count(*) FROM ip))',
  );
  if (result !== '2,1,5,3,3') throw new Error(`No people for ${email}: ${result}`);
}

/**
 * The made-up facts about Hassan of e2e/person-facts.spec.ts (after `addPeople`), as the server would have written them
 * (F3.6, T4.4-15): from a note item, an accepted fact, a suggestion, and the kinds that must never reach the page — a
 * suggestion about health that the writer should have dropped (marked normal, so it syncs and the page's filter must drop
 * it), a rejected suggestion, and a sensitive fact the owner typed, which stays on the server (02 §2.13).
 */
export async function addFacts(email: string): Promise<void> {
  const system = `'{"kind":"system"}'`;
  const result = await psql(
    'WITH owner AS (' +
      'SELECT u.id AS user_id, u.tenant_id, w.id AS personal FROM users u JOIN workspaces w ' +
      `ON w.tenant_id = u.tenant_id AND w.kind = 'personal' WHERE u.email = ${addressOfTests(email)}), ` +
      'p AS (SELECT people.id, people.tenant_id FROM people JOIN owner USING (tenant_id) ' +
      "WHERE display_name = 'حسن المخزن'), " +
      'n AS (INSERT INTO items (id, tenant_id, workspace_id, type, title, sort_key, created_by) ' +
      "SELECT gen_random_uuid(), owner.tenant_id, owner.personal, 'note'::item_type, 'كلام عن حسن', 'c1', " +
      `${system} FROM owner RETURNING id), ` +
      'f AS (INSERT INTO memory_facts (id, tenant_id, user_id, subject_type, subject_id, fact, source_item_id, ' +
      'sensitivity, status, decided_at, created_by) ' +
      "SELECT gen_random_uuid(), owner.tenant_id, owner.user_id, 'person'::memory_subject_type, p.id, v.fact, n.id, " +
      'v.sensitivity::fact_sensitivity, v.status::memory_fact_status, ' +
      "CASE WHEN v.status <> 'suggested' THEN now() END, v.created_by::jsonb FROM owner, p, n, (VALUES " +
      `('بيفضّل التواصل على الإيميل', 'normal', 'accepted', '{"kind":"pipeline"}'), ` +
      `('ابنه عنده امتحانات الأسبوع ده', 'normal', 'suggested', '{"kind":"pipeline"}'), ` +
      `('عنده سكر ومش بياكل حلويات', 'normal', 'suggested', '{"kind":"pipeline"}'), ` +
      `('بيحب يتكلم بالليل', 'normal', 'rejected', '{"kind":"pipeline"}'), ` +
      `('عنده ضغط', 'sensitive', 'accepted', '{"kind":"user","ref":{"via":"ui","confirmed":"ui"}}')) ` +
      'AS v (fact, sensitivity, status, created_by) RETURNING 1) ' +
      'SELECT count(*) FROM f',
  );
  if (result !== '5') throw new Error(`No facts for ${email}: ${result}`);
}

/**
 * The made-up projects of e2e/projects.spec.ts in the Personal workspace, as another device would have written them: the
 * group "الفروع" holds "افتتاح فرع التجمع" with two tasks (one done) and a subtask of the open one; "تجديد المنيو" has
 * no group and nothing in it.
 */
export async function addProjects(email: string): Promise<void> {
  const system = `'{"kind":"system"}'`;
  const result = await psql(
    'WITH owner AS (' +
      'SELECT u.tenant_id, w.id AS personal FROM users u JOIN workspaces w ' +
      `ON w.tenant_id = u.tenant_id AND w.kind = 'personal' WHERE u.email = ${addressOfTests(email)}), ` +
      'g AS (INSERT INTO project_groups (id, tenant_id, workspace_id, name, sort_key, created_by) ' +
      `SELECT gen_random_uuid(), owner.tenant_id, owner.personal, 'الفروع', 'a', ${system} FROM owner ` +
      'RETURNING id, tenant_id, workspace_id), ' +
      'p AS (INSERT INTO projects (id, tenant_id, workspace_id, group_id, name, sort_key, created_by) ' +
      `SELECT gen_random_uuid(), owner.tenant_id, owner.personal, g.id, 'افتتاح فرع التجمع', 'a', ${system} ` +
      'FROM owner, g RETURNING id, tenant_id, workspace_id), ' +
      'p2 AS (INSERT INTO projects (id, tenant_id, workspace_id, name, sort_key, created_by) ' +
      `SELECT gen_random_uuid(), owner.tenant_id, owner.personal, 'تجديد المنيو', 'b', ${system} ` +
      'FROM owner RETURNING 1), ' +
      'i AS (INSERT INTO items (id, tenant_id, workspace_id, project_id, type, title, status, completed_at, ' +
      'sort_key, created_by) ' +
      "SELECT gen_random_uuid(), p.tenant_id, p.workspace_id, p.id, 'task'::item_type, v.title, " +
      "v.status::item_status, CASE WHEN v.status = 'done' THEN now() END, v.sort_key, " +
      `${system} FROM p, (VALUES ('إمضاء عقد الإيجار', 'done', 'a'), ('تعيين طاقم الفرع', 'todo', 'b')) ` +
      'AS v (title, status, sort_key) RETURNING id, tenant_id, workspace_id, project_id, title), ' +
      's AS (INSERT INTO items (id, tenant_id, workspace_id, project_id, parent_item_id, type, title, status, ' +
      'sort_key, created_by) ' +
      "SELECT gen_random_uuid(), i.tenant_id, i.workspace_id, i.project_id, i.id, 'task'::item_type, " +
      `'مقابلة الشيف', 'todo'::item_status, 'c', ${system} FROM i WHERE i.title = 'تعيين طاقم الفرع' ` +
      'RETURNING 1) ' +
      "SELECT concat_ws(',', (SELECT count(*) FROM g), (SELECT count(*) FROM p), (SELECT count(*) FROM p2), " +
      '(SELECT count(*) FROM i), (SELECT count(*) FROM s))',
  );
  if (result !== '1,1,1,2,1') throw new Error(`No projects for ${email}: ${result}`);
}

/**
 * The made-up tags of e2e/tags.spec.ts, as another device would have written them: two tenant-wide tags, «موردين» on two
 * tasks of the Personal workspace and «الموردين» on a third, so a merge of the first into the second moves two items and
 * leaves three. No task has both: the server's link of one would have another id than the device's (§2.3).
 */
export async function addTags(email: string): Promise<void> {
  const system = `'{"kind":"system"}'`;
  const result = await psql(
    'WITH owner AS (' +
      'SELECT u.tenant_id, w.id AS personal FROM users u JOIN workspaces w ' +
      `ON w.tenant_id = u.tenant_id AND w.kind = 'personal' WHERE u.email = ${addressOfTests(email)}), ` +
      't AS (INSERT INTO tags (id, tenant_id, name, name_norm, created_by) ' +
      `SELECT gen_random_uuid(), owner.tenant_id, v.name, v.name, ${system} FROM owner, ` +
      "(VALUES ('موردين'), ('الموردين')) AS v (name) RETURNING id, tenant_id, name), " +
      'i AS (INSERT INTO items (id, tenant_id, workspace_id, type, title, status, sort_key, created_by) ' +
      "SELECT gen_random_uuid(), owner.tenant_id, owner.personal, 'task'::item_type, v.title, " +
      `'todo'::item_status, v.sort_key, ${system} FROM owner, ` +
      "(VALUES ('فاتورة الخضار', 'a'), ('عقد التوريد', 'b'), ('مراجعة الأسعار', 'c')) AS v (title, sort_key) " +
      'RETURNING id, tenant_id, title), ' +
      'l AS (INSERT INTO item_tags (id, tenant_id, item_id, tag_id) ' +
      'SELECT gen_random_uuid(), i.tenant_id, i.id, t.id FROM i JOIN t ON ' +
      "(t.name = 'موردين' AND i.title <> 'مراجعة الأسعار') OR (t.name = 'الموردين' AND i.title = 'مراجعة الأسعار') " +
      'RETURNING 1) ' +
      "SELECT concat_ws(',', (SELECT count(*) FROM t), (SELECT count(*) FROM i), (SELECT count(*) FROM l))",
  );
  if (result !== '2,3,3') throw new Error(`No tags for ${email}: ${result}`);
}

/** The live tags of the owner of `email` as the server has them, by name: "name items" with their live links. */
export async function tagsOnServer(email: string): Promise<string[]> {
  const rows = await psql(
    "SELECT t.name || ' ' || (SELECT count(*) FROM item_tags l WHERE l.tag_id = t.id AND l.deleted_at IS NULL) " +
      'FROM tags t WHERE t.deleted_at IS NULL AND t.tenant_id = ' +
      `(SELECT tenant_id FROM users WHERE email = ${addressOfTests(email)}) ORDER BY t.name`,
  );
  return rows === '' ? [] : rows.split('\n');
}

export interface NewNotification {
  kind: 'reminder' | 'capture_result';
  title: string;
}

/**
 * Adds sent notifications for the owner of `email` straight in Postgres, as the worker would (T4.3-05), from where
 * PowerSync streams them to every signed-in device.
 */
export async function addNotifications(
  email: string,
  notifications: NewNotification[],
): Promise<void> {
  const values = notifications.map(({ kind, title }) => {
    if (!PLAIN.test(title)) throw new Error(`Not a notification of the tests: ${title}`);
    return `('${kind}', '${title}')`;
  });
  const result = await psql(
    'INSERT INTO notifications (id, tenant_id, user_id, kind, title, dedupe_key, status, sent_at) ' +
      "SELECT gen_random_uuid(), owner.tenant_id, owner.id, v.kind, v.title, 'e2e:' || gen_random_uuid(), " +
      "'sent', now() " +
      `FROM (VALUES ${values.join(', ')}) AS v (kind, title), ` +
      `(SELECT id, tenant_id FROM users WHERE email = ${addressOfTests(email)}) AS owner`,
  );
  if (result !== `INSERT 0 ${String(notifications.length)}`) {
    throw new Error(`No notifications for ${email}: ${result}`);
  }
}

/** How many notifications of the owner of `email` the server has as read and as dismissed: `read dismissed`. */
export async function notificationStatesOnServer(email: string): Promise<string> {
  return psql(
    "SELECT count(*) FILTER (WHERE read_at IS NOT NULL) || ' ' || count(*) FILTER (WHERE status = 'dismissed') " +
      `FROM notifications WHERE ${rowOfOwner(email)}`,
  );
}

/** A made-up title of an item: letters, digits, spaces and a few marks, so it fits in SQL as text. */
const TITLE = /^[\p{L}\p{N} .،-]+$/u;

/**
 * Adds an open task with priority 2 to the Personal workspace of the owner of `email`, straight in Postgres as another
 * device would, from where PowerSync streams it to the app. Returns its id, for the link `dawwen://i/:itemId`.
 */
export async function addTask(email: string, title: string): Promise<string> {
  if (!TITLE.test(title)) throw new Error(`Not a title of the tests: ${title}`);
  const id = await psql(
    'INSERT INTO items (id, tenant_id, workspace_id, type, title, status, priority, sort_key, created_by) ' +
      `SELECT gen_random_uuid(), u.tenant_id, w.id, 'task', '${title}', 'todo', 2, 'a0', '{"kind":"system"}' ` +
      "FROM users u JOIN workspaces w ON w.tenant_id = u.tenant_id AND w.kind = 'personal' " +
      `WHERE u.email = ${addressOfTests(email)} RETURNING id`,
  );
  const [first = ''] = id.split('\n');
  if (!/^[0-9a-f-]{36}$/.test(first)) throw new Error(`No task for ${email}: ${id}`);
  return first;
}

/** What the server has of an item, which only an upload of a device changes: `status priority done|open`. */
export async function itemOnServer(id: string): Promise<string> {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Not an item of the tests');
  return psql(
    "SELECT status || ' ' || coalesce(priority::text, '-') || ' ' || " +
      "CASE WHEN completed_at IS NULL THEN 'open' ELSE 'done' END FROM items WHERE id = '" +
      id +
      "'",
  );
}

/**
 * Adds to the Personal workspace of the owner of `email` an event on Sunday 3 January 2027, 10:00–11:30 in Cairo, and a
 * task scheduled for Thursday 7 January, straight in Postgres, from where PowerSync streams them to the calendar
 * (T4.5-09). Returns their ids.
 */
export async function addCalendarItems(email: string): Promise<{ event: string; task: string }> {
  const system = `'{"kind":"system"}'`;
  const rows = await psql(
    'WITH owner AS (SELECT u.tenant_id, w.id AS personal FROM users u JOIN workspaces w ' +
      `ON w.tenant_id = u.tenant_id AND w.kind = 'personal' WHERE u.email = ${addressOfTests(email)}) ` +
      'INSERT INTO items (id, tenant_id, workspace_id, type, title, status, start_at, end_at, scheduled_for, ' +
      'sort_key, created_by) ' +
      'SELECT gen_random_uuid(), owner.tenant_id, owner.personal, v.type::item_type, v.title, ' +
      'v.status::item_status, v.start_at::timestamptz, v.end_at::timestamptz, v.scheduled_for::date, v.sort_key, ' +
      `${system} FROM owner, (VALUES ` +
      "('event', 'مقابلة المورد', NULL, '2027-01-03T08:00:00Z', '2027-01-03T09:30:00Z', NULL, 'a'), " +
      "('task', 'جرد المخزن', 'todo', NULL, NULL, '2027-01-07', 'b')) " +
      'AS v (type, title, status, start_at, end_at, scheduled_for, sort_key) RETURNING type, id',
  );
  const ids = new Map(rows.split('\n').map((line) => line.split('|') as [string, string]));
  const event = ids.get('event');
  const task = ids.get('task');
  if (!event || !task) throw new Error(`No calendar items for ${email}: ${rows}`);
  return { event, task };
}

/** The days of an item on the server, which only an upload of a device changes: `scheduled_for start_at`. */
export async function itemDatesOnServer(id: string): Promise<string> {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Not an item of the tests');
  return psql(
    "SELECT coalesce(scheduled_for::text, '-') || ' ' || " +
      `coalesce(to_char(start_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"'), '-') FROM items WHERE id = '${id}'`,
  );
}

/** The tenant of the owner of `email`, as an SQL condition on the table of `alias`. */
function tenantOfOwner(email: string, alias: string): string {
  return `${alias}.tenant_id = (SELECT tenant_id FROM users WHERE email = ${addressOfTests(email)})`;
}

/** Rows of `json_build_object`, one a line, as psql prints them. */
const jsonRows = <T>(rows: string): T[] =>
  rows === '' ? [] : rows.split('\n').map((row) => JSON.parse(row) as T);

export interface CaptureOnServer {
  source: string;
  kind: string;
  upload_state: string;
  provenance: string;
  raw_text: string | null;
  /** The text of the parts of someone else's words, in order. */
  external: string[];
}

/** The text captures the server has of the owner of `email`, oldest first, which only an upload of a device writes. */
export async function textCapturesOnServer(email: string): Promise<CaptureOnServer[]> {
  const rows = await psql(
    'SELECT json_build_object(' +
      "'source', c.source, 'kind', c.kind, 'upload_state', c.upload_state, 'provenance', c.provenance, " +
      "'raw_text', c.raw_text, 'external', coalesce((SELECT json_agg(part->>'text' ORDER BY (part->>'ix')::int) " +
      "FROM jsonb_array_elements(c.parts) AS part WHERE part->>'role' = 'external'), '[]'::json)) " +
      `FROM captures c WHERE c.deleted_at IS NULL AND c.kind = 'text' AND ${tenantOfOwner(email, 'c')} ` +
      'ORDER BY c.created_at, c.id',
  );
  return jsonRows<CaptureOnServer>(rows);
}

export interface NoteOnServer {
  title: string;
  priority: number | null;
  filing_state: string;
  provenance: string;
  /** Its tags, by name, in alphabetical order. */
  tags: string[];
  /** The fields locked on it (`item_field_locks`), in alphabetical order. */
  locked: string[];
}

/** The live notes the server has of the owner of `email`, oldest first, which only an upload of a device writes. */
export async function notesOnServer(email: string): Promise<NoteOnServer[]> {
  const rows = await psql(
    'SELECT json_build_object(' +
      "'title', i.title, 'priority', i.priority, 'filing_state', i.filing_state, 'provenance', i.provenance, " +
      "'tags', coalesce((SELECT json_agg(t.name ORDER BY t.name) FROM item_tags it JOIN tags t " +
      'ON t.tenant_id = it.tenant_id AND t.id = it.tag_id ' +
      "WHERE it.tenant_id = i.tenant_id AND it.item_id = i.id AND it.deleted_at IS NULL), '[]'::json), " +
      "'locked', coalesce((SELECT json_agg(l.field ORDER BY l.field) FROM item_field_locks l " +
      "WHERE l.tenant_id = i.tenant_id AND l.item_id = i.id AND l.unlocked_at IS NULL), '[]'::json)) " +
      `FROM items i WHERE i.deleted_at IS NULL AND i.type = 'note' AND ${tenantOfOwner(email, 'i')} ` +
      'ORDER BY i.created_at, i.id',
  );
  return jsonRows<NoteOnServer>(rows);
}

/** A made-up script of three timed parts, as `brief.morning.script` and the TTS step would write it (F5.2). */
const BRIEF_SCRIPTS = {
  ar: [
    ['greeting', 'صباح الخير يا سامي. النهارده الحد.', 0],
    ['top3', 'أهم حاجة تكلّم المورد.', 8000],
    ['question', 'تحب نبدأ بإيه؟', 16000],
  ],
  en: [
    ['greeting', 'Good morning, Sami. Today is Sunday.', 0],
    ['top3', 'First, call the supplier.', 8000],
    ['question', 'Where do you want to start?', 16000],
  ],
} as const;

/**
 * A brief of the owner of `email` for `date` (a `YYYY-MM-DD` within the 30 days that sync), as the worker writes it
 * (02 §2.7): `ready` with its audio in object storage, or `text_only` without.
 */
export async function addBrief(
  email: string,
  { date, locale, status }: { date: string; locale: 'ar' | 'en'; status: 'ready' | 'text_only' },
): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Not a day');
  const sections = BRIEF_SCRIPTS[locale].map(([kind, text, start_ms]) => ({
    kind,
    text,
    refs: [],
    start_ms,
  }));
  const script = JSON.stringify({ sections });
  const isReady = status === 'ready';
  const result = await psql(
    'INSERT INTO briefs (id, tenant_id, user_id, date, locale, script, script_hash, voice, audio_object_key, ' +
      'duration_ms, status) ' +
      `SELECT gen_random_uuid(), u.tenant_id, u.id, '${date}', '${locale}', '${script}'::jsonb, 'sha256:e2e', ` +
      (isReady
        ? `'fixture-voice', 't/' || u.tenant_id || '/tts/e2e.mp3', 24000, 'ready' `
        : "NULL, NULL, NULL, 'text_only' ") +
      `FROM users u WHERE u.email = ${addressOfTests(email)}`,
  );
  if (result !== 'INSERT 0 1') throw new Error(`No brief for ${email}: ${result}`);
}

/** `played|listened_ms` of the owner's brief of `date`: `played` is `t` once `brief.markPlayed` reached the server. */
export async function briefOnServer(email: string, date: string): Promise<string> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Not a day');
  return psql(
    `SELECT (played_at IS NOT NULL) || '|' || listened_ms FROM briefs ` +
      `WHERE ${rowOfOwner(email)} AND date = '${date}'`,
  );
}
