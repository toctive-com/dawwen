// SPDX-License-Identifier: AGPL-3.0-only
// Every F2.4 table case (T2.4-08), in row order. Plain data and plain functions, so that the same bundle runs in Node
// (`table.test.ts`) and in Hermes (`apps/mobile/parity/hermes-table.ts`).
import { CASES_R01_R05 } from './cases-r01-r05.js';
import { CASES_R06_R14 } from './cases-r06-r14.js';
import { CASES_R15_R21 } from './cases-r15-r21.js';
import { CASES_R19_R20 } from './cases-r19-r20.js';
import type { TableCase } from './harness.js';

export { checkCase, runTable, type Expected, type TableCase, type TableReport } from './harness.js';

const ORDER = (a: TableCase, b: TableCase) => a.rule.localeCompare(b.rule);

/** The F2.4 table, sorted by rule id (stable: the cases of a row keep their order). */
export const TABLE_CASES: readonly TableCase[] = [
  ...CASES_R01_R05,
  ...CASES_R06_R14,
  ...CASES_R15_R21,
  ...CASES_R19_R20,
].sort(ORDER);
