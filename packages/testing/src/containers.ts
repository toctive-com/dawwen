// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The timeout of a hook that stops a test container (`afterAll(() => postgres.stop(), CONTAINER_STOP_MS)`). Stopping is a
 * kill and the removal of the container and its volume by the Docker daemon, which on a CI runner also serves the other
 * test files that start and stop containers at the same time. There it has taken longer than vitest's default hook
 * timeout of 10 s, and the run failed after every test had passed. A minute is well above what it took, and still ends a
 * daemon that hangs.
 */
export const CONTAINER_STOP_MS = 60_000;
