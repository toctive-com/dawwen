// SPDX-License-Identifier: AGPL-3.0-only
// The token of an emailed link sits after `#t=`: a fragment never reaches a server or its logs (F0.4).

const TOKEN = /^[\w-]{43}$/;

/** The token of `https://…/auth/verify#t=<token>`, or `undefined`. */
export function tokenOfUrl(url: string | null | undefined): string | undefined {
  const at = url?.indexOf('#') ?? -1;
  if (!url || at < 0) return undefined;
  const token = new URLSearchParams(url.slice(at + 1)).get('t') ?? '';
  return TOKEN.test(token) ? token : undefined;
}
