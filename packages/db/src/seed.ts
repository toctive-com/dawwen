// SPDX-License-Identifier: AGPL-3.0-only
import { deterministicId } from '@dawwen/core';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { randomBytes } from 'node:crypto';
import { createIdGenerator } from '@dawwen/core';
import { NEW_ROW, writeAliases } from './commands/aliases.js';
import { withNameNorm } from './commands/repo.js';
import { tenants, user_settings, users, workspaces } from './schema/index.js';

const TENANT = '01900000-0000-7000-9000-000000000001';
const OWNER = '01900000-0000-7000-9000-000000000002';

/**
 * Adds the synthetic demo tenant with made-up sample data, for development and demos; existing rows stay as they are.
 * Connect as `dawwen_owner`, the only role that may create a synthetic tenant.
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
      // The sample data is the synthetic demo tenant (02-architecture §2.2). It never goes into a real tenant.
      const [tenant] = await tx
        .select({ synthetic: tenants.synthetic })
        .from(tenants)
        .where(eq(tenants.id, TENANT));
      if (!tenant?.synthetic) throw new Error(`Tenant ${TENANT} exists and is not synthetic`);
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
          id: deterministicId(TENANT, 'user_settings', OWNER),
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
      const sample: Parameters<typeof withNameNorm>[0][] = [
        {
          ...common,
          id: '01900000-0000-7000-9000-000000000011',
          name: 'مطعم زايد',
          name_alt: 'Zayed Restaurant',
          kind: 'business',
          color: 'orange',
          icon: 'utensils',
          capacity_share_pct: 50,
          vocabulary: [
            { term: 'المورد', variants: ['el mored'], kind: 'jargon' },
            { term: 'الشيفت', variants: ['shift'], kind: 'jargon' },
            { term: 'طلبات', variants: ['Talabat'], kind: 'brand' },
          ],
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
          vocabulary: [
            { term: 'الديبلوي', variants: ['deploy'], kind: 'jargon' },
            { term: 'السبرنت', variants: ['sprint'], kind: 'jargon' },
            { term: 'العميل', variants: ['client'], kind: 'jargon' },
          ],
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
      ] as const;
      await tx.insert(workspaces).values(sample.map(withNameNorm)).onConflictDoNothing();
      const options = {
        tenantId: TENANT,
        now: new Date(),
        newId: createIdGenerator({ now: Date.now, randomBytes }),
      };
      for (const workspace of sample)
        await writeAliases(tx, 'workspaces', workspace, NEW_ROW, options);
    });
  } finally {
    await client.end();
  }
}
