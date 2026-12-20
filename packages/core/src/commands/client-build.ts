// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';

/** The ways an app reaches its users. Each one is updated on its own, so each one has its own oldest version. */
export const CLIENT_CHANNELS = ['ios', 'android', 'web', 'desktop'] as const;
export type ClientChannel = (typeof CLIENT_CHANNELS)[number];

/** The header with the build that sends a request. */
export const CLIENT_BUILD_HEADER = 'x-dawwen-build';

const BUILD = /^(ios|android|web|desktop)-(0|[1-9]\d{0,8})$/;

/** `ios-42`: the channel, and a number that goes up with every release of it, also over the air. */
export const buildIdSchema = z.string().regex(BUILD);

/** The server refuses a build below the number of its channel. A channel without a number accepts every build. */
export type OldestBuilds = Readonly<Partial<Record<ClientChannel, number>>>;

/** `buildId` is valid for `buildIdSchema`. Anything else counts as too old. */
export function isTooOld(buildId: string, oldest: OldestBuilds): boolean {
  const [, channel, number] = BUILD.exec(buildId) ?? [];
  if (!channel) return true;
  return Number(number) < (oldest[channel as ClientChannel] ?? 0);
}
