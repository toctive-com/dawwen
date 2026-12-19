// SPDX-License-Identifier: AGPL-3.0-only
/** Every product row belongs to a tenant (D-002). */
export interface TenantRow {
  tenant_id: string;
}

/** A deterministic, valid UUIDv7 for tests: the same number always gives the same id. */
export function testId(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`Invalid id number: ${n}`);
  return `01900000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
}

/**
 * Defines a row factory. Building a row always needs a tenant, and neither the defaults nor the
 * overrides can replace it, so a test cannot create a row in the wrong tenant by accident.
 */
export function defineFactory<Row extends TenantRow>(
  defaults: (sequence: number) => Omit<Row, 'tenant_id'>,
) {
  let sequence = 0;
  return (tenantId: string, overrides: Partial<Omit<Row, 'tenant_id'>> = {}): Row => {
    if (!tenantId) throw new TypeError('A factory needs a tenant id');
    sequence += 1;
    return { ...defaults(sequence), ...overrides, tenant_id: tenantId } as Row;
  };
}
