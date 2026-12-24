// SPDX-License-Identifier: AGPL-3.0-only
// The reports of violations of the security policy that browsers sent to `csp-reports` of compose.e2e.yml (T0.7-28).
// They also come from workers, whose violations no page hears.
import { type APIRequestContext, request } from '@playwright/test';
import { CSP_REPORTS } from './ports';

export interface CspReport {
  directive: string;
  blocked: string;
  source: string;
}

/** The body of a `report-uri` report (`application/csp-report`). */
interface Body {
  'csp-report'?: Record<string, unknown>;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

async function collector<T>(call: (api: APIRequestContext) => Promise<T>): Promise<T> {
  // The certificate of `edge`, which only the tests accept.
  const api = await request.newContext({ ignoreHTTPSErrors: true });
  try {
    return await call(api);
  } finally {
    await api.dispose();
  }
}

export function readCspReports(): Promise<CspReport[]> {
  return collector(async (api) => {
    const bodies = (await (await api.get(CSP_REPORTS)).json()) as string[];
    return bodies.map((body) => {
      const report = (JSON.parse(body) as Body)['csp-report'] ?? {};
      return {
        directive: text(report['effective-directive']) || text(report['violated-directive']),
        blocked: text(report['blocked-uri']),
        source: text(report['source-file']) || text(report['document-uri']),
      };
    });
  });
}

export async function forgetCspReports(): Promise<void> {
  await collector((api) => api.delete(CSP_REPORTS));
}
