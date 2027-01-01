// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  anchorsOf,
  type Case,
  checkAlerts,
  checkRunbook,
  promtoolTests,
  readCases,
  readRules,
  type Rule,
  RUNBOOK_BASE,
  slug,
} from './check-alerts.ts';

const rules = readRules();
const cases = readCases();
const byName = new Map(rules.map((rule) => [rule.alert, rule]));

/**
 * The thresholds of F0.8, 06-quality §8.3, 02-architecture §2.1 (the search sweep), §3.3, §8.1.1 and §8.2, 03-ai §1.6
 * (the catalog sync, T0.9-06) and 03-ai §2.1 rule 3, as each rule must say them.
 */
const SPEC: Record<string, { expr: string[]; for?: string; severity: Rule['labels']['severity'] }> =
  {
    DeadLetterJob: { expr: ['queue="dead_letters"', '> 0'], severity: 'warning' },
    HighErrorRate: { expr: ['status=~"5.."', '[10m]', '> 0.02'], severity: 'critical' },
    PipelineSlow: { expr: ['histogram_quantile(0.95', '[1h]', '> 25'], severity: 'warning' },
    WindowSweepLate: { expr: ['queue="sync.window_sweep"', '[26h]', '< 1'], severity: 'warning' },
    // 03-ai §2.1 rule 3: second requests reached 10 % of a task's calls today, so hedging paused.
    HedgeCapReached: {
      expr: ['dawwen_ai_hedges_total{code="capped"}', '[1h]', '> 0'],
      severity: 'warning',
    },
    DefaultModelMissing: {
      expr: ['last_over_time(dawwen_ai_default_models_missing', '[26h]', '> 0'],
      severity: 'warning',
    },
    CatalogSyncLate: { expr: ['queue="ai.catalog.sync"', '[26h]', '< 1'], severity: 'warning' },
    // 02-architecture §2.1 *Text search*: a search_dirty mark older than 30 minutes, for 10 minutes.
    SearchIndexBehind: {
      expr: ['dawwen_search_dirty_oldest_seconds', '> 1800'],
      for: '10m',
      severity: 'warning',
    },
    DiskAlmostFull: { expr: ['> 0.80'], for: '10m', severity: 'warning' },
    HostMemoryLow: { expr: ['< 0.10'], for: '5m', severity: 'critical' },
    HostMemoryHeadroom: { expr: ['< 1.5 * 1024 * 1024 * 1024'], for: '15m', severity: 'warning' },
    HostSwapIn: { expr: ['node_vmstat_pswpin', '> 0'], for: '15m', severity: 'warning' },
    ContainerOomKilled: { expr: ['node_vmstat_oom_kill', '> 0'], severity: 'critical' },
    CertificateExpiring: { expr: ['< 14 * 86400'], severity: 'warning' },
    PostgresRestarted: {
      expr: ['changes(pg_postmaster_start_time_seconds', '> 0'],
      severity: 'critical',
    },
    PostgresConnectionsHigh: {
      expr: ['pg_settings_max_connections', '> 0.70'],
      for: '15m',
      severity: 'warning',
    },
    PowerSyncSlotWalRetained: { expr: ['> 2 * 1024 * 1024 * 1024'], severity: 'warning' },
    PowerSyncSlotInactive: { expr: ['slot_is_active == 0'], for: '30m', severity: 'warning' },
    PowerSyncSlotWalLost: { expr: ['wal_status=~"unreserved|lost"'], severity: 'critical' },
    WalArchiveFailing: {
      expr: ['increase(pg_stat_archiver_failed_count', '> 0'],
      severity: 'critical',
    },
    WalArchiveLag: { expr: ['> 15 * 60'], severity: 'critical' },
    BackupTooOld: { expr: ['> 26 * 3600'], severity: 'critical' },
    ArchiveQueueFilling: { expr: ['>= 0.25 < 0.50'], severity: 'warning' },
    ArchiveQueueCritical: { expr: ['>= 0.50'], severity: 'critical' },
    WalArchivingPaused: { expr: ['== 1'], severity: 'critical' },
    B2KeyExpiring: { expr: ['< 14 * 86400'], severity: 'warning' },
    AiBudget50: { expr: ['scope="ai"', '>= 0.50 < 0.80'], severity: 'info' },
    AiBudget80: { expr: ['scope="ai"', '>= 0.80 < 1'], severity: 'warning' },
    AiBudget100: { expr: ['scope="ai"', '>= 1'], severity: 'critical' },
    OpsBudget80: { expr: ['scope="ops"', '>= 0.80 < 1'], severity: 'warning' },
    OpsBudget100: { expr: ['scope="ops"', '>= 1'], severity: 'critical' },
    WhatsAppBudget80: { expr: ['scope="whatsapp"', '>= 0.80 < 1'], severity: 'warning' },
    WhatsAppBudget100: { expr: ['scope="whatsapp"', '>= 1'], severity: 'critical' },
    // F0.8-AC3: the daily reconciliation with OpenRouter's activity (T0.8-08).
    AiCostDrift: { expr: ['dawwen_ai_cost_drift_ratio', '> 0.01'], severity: 'warning' },
  };

describe('[F0.8-AC10] infra/alerts/*.rules.yaml', () => {
  test('has every alert of F0.8, and no other', () => {
    expect(rules.map(({ alert }) => alert).toSorted()).toEqual(Object.keys(SPEC).toSorted());
  });

  test.each(Object.entries(SPEC))('%s has the threshold of the spec', (name, spec) => {
    const rule = byName.get(name);
    const expr = rule?.expr.replace(/\s+/g, ' ');
    for (const part of spec.expr) expect(expr).toContain(part);
    expect(rule?.for).toBe(spec.for);
    expect(rule?.labels.severity).toBe(spec.severity);
  });

  test('every alert has a runbook section that exists, and cases that fire and stay silent', () => {
    expect(checkAlerts(rules, cases)).toEqual([]);
  });

  test('the critical archive queue alert repeats every 15 minutes', () => {
    expect(byName.get('ArchiveQueueCritical')?.labels.repeat).toBe('15m');
  });
});

describe('checks', () => {
  const rule = rules[0] as Rule;
  const fires: Case = {
    alert: rule.alert,
    fires: true,
    title: 'x',
    interval: '1m',
    series: {},
    at: '1m',
    labels: {},
  };

  test('a missing case, an unknown alert and a name twice', () => {
    expect(checkAlerts([rule, rule], [fires, { ...fires, alert: 'Nothing' }])).toEqual([
      `${rule.alert}: defined twice`,
      `${rule.alert}: no case in tests/metrics.yaml where it stays silent`,
      `${rule.alert}: no case in tests/metrics.yaml where it stays silent`,
      'tests/metrics.yaml: "x" names no alert (Nothing)',
    ]);
  });

  test('runbook links', () => {
    expect(checkRunbook(`${RUNBOOK_BASE}docs/ops/alerts.md#deadletterjob`)).toBeUndefined();
    expect(checkRunbook(`${RUNBOOK_BASE}docs/ops/alerts.md#nothing`)).toContain(
      'no section #nothing',
    );
    expect(checkRunbook(`${RUNBOOK_BASE}docs/ops/nothing.md#x`)).toContain('does not exist');
    expect(checkRunbook(`${RUNBOOK_BASE}README.md#x`)).toContain('not a file of docs/ops');
  });

  test('anchors as GitHub makes them', () => {
    expect(slug('PowerSyncSlot')).toBe('powersyncslot');
    expect(slug('Token reuse')).toBe('token-reuse');
    expect(anchorsOf('# A\ntext\n### B c (d)\n')).toEqual(['a', 'b-c-d']);
  });

  test('promtool tests take labels and annotations from the rule', () => {
    const silent = { ...fires, fires: false, labels: {} };
    const built = promtoolTests(
      [rule],
      [{ ...fires, labels: { env: 'production' } }, silent],
      '/alerts',
    ) as {
      rule_files: string[];
      tests: { alert_rule_test: { exp_alerts: unknown[] }[] }[];
    };
    expect(built.rule_files).toContain(`/alerts/${rule.file}`);
    expect(built.tests[0]?.alert_rule_test[0]?.exp_alerts).toEqual([
      { exp_labels: { ...rule.labels, env: 'production' }, exp_annotations: rule.annotations },
    ]);
    expect(built.tests[1]?.alert_rule_test[0]?.exp_alerts).toEqual([]);
    expect(() => promtoolTests([], [fires], '/alerts')).toThrow();
  });
});
