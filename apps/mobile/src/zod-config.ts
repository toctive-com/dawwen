// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';

/**
 * Zod builds faster parsers with `new Function` where it may, and finds out by trying once. The security policy of the
 * web and the desktop app (infra/web/csp.json) forbids it, so the try only adds a reported violation (T0.7-28), and
 * Hermes on the phones has no `new Function` either.
 */
z.config({ jitless: true });
