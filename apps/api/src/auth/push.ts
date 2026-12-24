// SPDX-License-Identifier: AGPL-3.0-only
// Security pushes to the owner's other devices (02-architecture §4.2): the notice of a covered change and the new-device
// alert. Class `security`: never suppressed, never counted against the daily push budget (D-077). They carry no content
// beyond the platform and the time. The channel itself arrives with F4.3; until then nothing is delivered.

export type SecurityPush =
  | {
      kind: 'new_device_sign_in';
      /** The device that signed in, and how. */
      platform: string;
      /** `passkey`: an informational notice. An email-only method: "not you? revoke" (§4.2). */
      method: 'magic_link' | 'email_code' | 'passkey';
      /** Revokes that device in one tap, without a step-up (`POST /v1/auth/new-device/revoke`). */
      revokeToken: string;
    }
  | {
      kind: 'step_up_change';
      /** What changed, as a code such as `settings.updateSecurity`. */
      action: string;
    };

export interface SecurityPushes {
  /** Sends one push to each device. Returns whether any was delivered. Never throws. */
  send(
    target: { tenantId: string; userId: string; deviceIds: readonly string[] },
    push: SecurityPush,
  ): Promise<boolean>;
}

/** Until the push channel exists (F4.3): nothing is delivered, and the security trail says so. */
export const noPushes: SecurityPushes = { send: () => Promise.resolve(false) };

/** For tests: keeps what would have been delivered. */
export function createMemoryPushes(): SecurityPushes & {
  sent: { deviceIds: readonly string[]; push: SecurityPush }[];
} {
  const sent: { deviceIds: readonly string[]; push: SecurityPush }[] = [];
  return {
    sent,
    send: (target, push) => {
      sent.push({ deviceIds: target.deviceIds, push });
      return Promise.resolve(target.deviceIds.length > 0);
    },
  };
}
