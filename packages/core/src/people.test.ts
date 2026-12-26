// SPDX-License-Identifier: AGPL-3.0-only
// The device checks the same shapes as the database (people.ts of packages/db, tested in schema.integration.test.ts).
import { expect, test } from 'vitest';
import { deterministicId } from './ids.js';
import { emailSchema, PERSON_NAME_MAX, phoneE164Schema, whatsappIdSchema } from './people.js';
import { DEVICE_ROWS } from './sync/rows.js';

const TENANT = '0190a1b2-0000-7000-8000-000000000001';
const stamps = {
  tenant_id: TENANT,
  created_at: '2026-12-26T10:00:00.000Z',
  updated_at: '2026-12-26T10:00:00.000Z',
  created_by: { kind: 'user', user_id: '0190a1b2-0000-7000-8000-000000000002' },
} as const;

test('a phone is E.164 and a WhatsApp id its digits', () => {
  expect(phoneE164Schema.safeParse('+201012345678').success).toBe(true);
  for (const typed of ['01012345678', '+2010 1234 5678', '+0123456789', '+2']) {
    expect(phoneE164Schema.safeParse(typed).success).toBe(false);
  }
  expect(whatsappIdSchema.safeParse('201012345678').success).toBe(true);
  expect(whatsappIdSchema.safeParse('+201012345678').success).toBe(false);
});

test('an email is what the database accepts, so a stored person stays editable on a device', () => {
  for (const email of ['hassan@example.com', 'a@b', 'حسن@example.com']) {
    expect(emailSchema.safeParse(email).success, email).toBe(true);
  }
  for (const email of ['hassan', 'a@b@c', 'has san@example.com', `${'a'.repeat(250)}@b.eg`]) {
    expect(emailSchema.safeParse(email).success, email).toBe(false);
  }
  // Postgres `[:space:]` does not hold the no-break space, so neither does the device.
  expect(emailSchema.safeParse('has\u00a0san@example.com').success).toBe(true);
});

test('a new person on a device gets the defaults of the database', () => {
  const row = DEVICE_ROWS.people.parse({
    ...stamps,
    id: '0190a1b2-0000-7000-8000-000000000003',
    display_name: 'حسن',
  });
  expect(row).toMatchObject({ relationship: 'other', phone_e164: null, deleted_at: null });
  for (const display_name of ['', 'ح'.repeat(PERSON_NAME_MAX + 1)]) {
    expect(DEVICE_ROWS.people.safeParse({ ...row, display_name }).success).toBe(false);
  }
  expect(DEVICE_ROWS.people.safeParse({ ...row, email: 'hassan' }).success).toBe(false);
  expect(DEVICE_ROWS.people.safeParse({ ...row, relationship: 'cousin' }).success).toBe(false);
});

test('a link of a person and a workspace has the id of the pair', () => {
  const [person_id, workspace_id] = [
    '0190a1b2-0000-7000-8000-000000000004',
    '0190a1b2-0000-7000-8000-000000000005',
  ];
  const id = deterministicId(TENANT, 'person_workspaces', person_id, workspace_id);
  // Two devices that link the same pair offline write the same row (02 §2.3); the key is ordered.
  expect(deterministicId(TENANT, 'person_workspaces', workspace_id, person_id)).not.toBe(id);
  const row = DEVICE_ROWS.person_workspaces.parse({ ...stamps, id, person_id, workspace_id });
  expect(row).toMatchObject({ role_title: null, deleted_at: null });
  expect(
    DEVICE_ROWS.person_workspaces.safeParse({ ...row, role_title: 'م'.repeat(61) }).success,
  ).toBe(false);
});
