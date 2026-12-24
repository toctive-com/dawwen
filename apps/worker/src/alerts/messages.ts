// SPDX-License-Identifier: AGPL-3.0-only
// The emails of the security alert class (06-quality §8.3): the kind, the time, the device and a short fingerprint of
// the network, with the devices screen and the runbook. Codes and times only, never what someone wrote.
import type { MessageKey } from '@dawwen/i18n';
import type { EmailContent, Writer } from '@dawwen/notify';
import type { Candidate } from './evaluate.js';

/** The subject of each row of security.yaml. A row without one gets `alerts.subject_other`. */
export const SUBJECTS: Readonly<Record<string, MessageKey>> = {
  'token-reuse': 'alerts.subject_token_reuse',
  'capture-credential-reuse': 'alerts.subject_capture_credential_reuse',
  'probe-credential-misuse': 'alerts.subject_probe_credential_misuse',
  grants: 'alerts.subject_grants',
  'sign-in-failures': 'alerts.subject_sign_in_failures',
  'rejected-inbound': 'alerts.subject_rejected_inbound',
  'rate-limit': 'alerts.subject_rate_limit',
};

export interface Links {
  /** Where the owner revokes a device: the devices screen of the web app (T0.4-09). */
  devices: string;
  /** The base of the runbooks, such as https://github.com/toctive-com/dawwen/blob/main/. */
  runbooks: string;
}

const short = (id: string) => id.slice(0, 8);

const moment = ({ format }: Writer, at: Date) =>
  `${format.date(at, { year: true })} ${format.time(at)}`;

export function alertEmail(writer: Writer, alert: Candidate, links: Links): EmailContent {
  const { t } = writer;
  return {
    subject: t(SUBJECTS[alert.rule.id] ?? 'alerts.subject_other'),
    paragraphs: [
      t('alerts.intro'),
      [
        t('alerts.kind', { kind: alert.kind }),
        t('alerts.when', { time: moment(writer, alert.lastEventAt) }),
        alert.deviceId
          ? t('alerts.device', { device: short(alert.deviceId) })
          : t('alerts.device_none'),
        ...(alert.ipHash
          ? [t('alerts.network', { network: alert.ipHash.toString('hex').slice(0, 8) })]
          : []),
        ...(alert.events > 1 ? [t('alerts.count', { count: alert.events })] : []),
      ].join('\n'),
      t('alerts.runbook', { url: new URL(alert.rule.runbook, links.runbooks).href }),
    ],
    action: { label: t('alerts.action'), url: links.devices },
  };
}

/** The one email at the hourly limit, which lists the alerts it stands for. */
export function summaryEmail(
  writer: Writer,
  alerts: readonly Candidate[],
  links: Links,
): EmailContent {
  const { t } = writer;
  return {
    subject: t('alerts.summary_subject', { count: alerts.length }),
    paragraphs: [
      t('alerts.summary_intro'),
      alerts
        .map((alert) =>
          t('alerts.summary_line', { kind: alert.kind, time: moment(writer, alert.lastEventAt) }),
        )
        .join('\n'),
    ],
    action: { label: t('alerts.action'), url: links.devices },
  };
}
