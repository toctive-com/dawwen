// SPDX-License-Identifier: AGPL-3.0-only
// Ports of their own, so the tests never meet a running `pnpm dev`.
export const API = 'http://localhost:8090';
export const WEB = 'http://localhost:8091';
/** The side door of apps/api/src/auth/testing/e2e-server.ts: mails, users and the clock. */
export const CONTROL = 'http://localhost:8099';

export const portOf = (origin: string) => new URL(origin).port;
