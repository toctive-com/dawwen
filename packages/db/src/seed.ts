// SPDX-License-Identifier: AGPL-3.0-only
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { tenants, user_settings, users, workspaces } from './schema/index.js';

const TENANT = '01900000-0000-7000-9000-000000000001';
const OWNER = '01900000-0000-7000-9000-000000000002';

/**
 * Adds made-up sample data for development; existing rows stay as they are. Connect as `dawwen_owner`.
 * Projects, people and items follow with their tables.
 */
export async function seed(connectionString: string): Promise<void> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await drizzle(client).transaction(async (tx) => {
      await tx
        .insert(tenants)
        .values({ id: TENANT, name: 'دوّن — بيانات تجريبية', synthetic: true })
        .onConflictDoNothing();
      await tx
        .insert(users)
        .values({
          id: OWNER,
          tenant_id: TENANT,
          email: 'owner@example.com',
          display_name: 'كريم',
          locale: 'ar',
          timezone: 'Africa/Cairo',
          role: 'owner',
        })
        .onConflictDoNothing();
      await tx
        .insert(user_settings)
        .values({
          // UUIDv5, as clients compute it (02-architecture §2.1); the shared function arrives with T0.5-17.
          id: '01900000-0000-5000-9000-000000000003',
          tenant_id: TENANT,
          user_id: OWNER,
          locale: 'ar',
          timezone: 'Africa/Cairo',
          location_city: 'القاهرة',
          location_lat: 30.04,
          location_lng: 31.24,
          religious_features_enabled: true,
        })
        .onConflictDoNothing();
      const common = { tenant_id: TENANT, created_by: { kind: 'system' as const } };
      await tx
        .insert(workspaces)
        .values([
          {
            ...common,
            id: '01900000-0000-7000-9000-000000000011',
            name: 'مطعم زايد',
            name_alt: 'Zayed Restaurant',
            kind: 'business',
            color: 'orange',
            icon: 'utensils',
            capacity_share_pct: 50,
            vocabulary: ['المورد', 'الشيفت', 'طلبات'],
            sort_key: 'a0',
          },
          {
            ...common,
            id: '01900000-0000-7000-9000-000000000012',
            name: 'Toctive',
            name_alt: 'توكتيف',
            kind: 'business',
            color: 'blue',
            icon: 'code',
            capacity_share_pct: 40,
            vocabulary: ['الديبلوي', 'السبرنت', 'العميل'],
            sort_key: 'a1',
          },
          {
            ...common,
            id: '01900000-0000-7000-9000-000000000013',
            name: 'شخصي',
            name_alt: 'Personal',
            kind: 'personal',
            color: 'green',
            icon: 'user',
            capacity_share_pct: 10,
            pulse_enabled: false,
            sort_key: 'a2',
          },
        ])
        .onConflictDoNothing();
    });
  } finally {
    await client.end();
  }
}
