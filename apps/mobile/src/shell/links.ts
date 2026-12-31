// SPDX-License-Identifier: AGPL-3.0-only
// Every link that opens the app passes here before the router sees it (E4 F4.7 Behavior 2, 02-architecture §9.7): a
// `dawwen://` link, an app link on https://dawwen.toctive.com, or a path. Any app or page can make one, so it is rebuilt
// from what the registry declares, and nothing else of it reaches a screen.
import { parseDeepLink } from '@dawwen/core/deep-link';
import { linkPath, type ResolvedRoute, resolveRoute } from '@dawwen/core/shell';
import { destinations } from './destinations';

/**
 * No route has this path, so the router opens app/+not-found.tsx: Today, and a toast that says the place is not there
 * yet. Nothing of the link goes with it.
 */
export const LINK_NOT_FOUND = '/link-not-found';

/**
 * Pages that are no destination and take no values, opened by path only: the start, sign-in, passkeys, and the emailed
 * sign-in link, whose token the page reads from the link itself (src/auth/link-token).
 */
const OTHER_PATHS: ReadonlySet<string> = new Set(['/', '/sign-in', '/passkeys', '/auth/verify']);
/** The pages for development (app/dev). */
const DEV_PATH = /^\/dev(\/[a-z0-9-]{1,64}){1,2}$/;

/** The path the router opens for a link: a canonical one with the declared values only, or `LINK_NOT_FOUND`. */
export function canonicalPathOf(link: string): string {
  const route = resolveRoute(destinations(), link);
  if (route) return pathOfRoute(route);
  // Capture links and sign-in answers (parseDeepLink): their screens read and check the link itself.
  const deepLink = parseDeepLink(link);
  if (deepLink) return `/${deepLink.path}`;
  const path = linkPath(link);
  return path !== null && (OTHER_PATHS.has(path) || DEV_PATH.test(path)) ? path : LINK_NOT_FOUND;
}

/** The route with its parameters, then its query in declared order. */
export function pathOfRoute({ destination, params, query }: ResolvedRoute): string {
  const path = destination.route.replaceAll(/:(\w+)/g, (_, name: string) =>
    encodeURIComponent(params[name] ?? ''),
  );
  const search = new URLSearchParams();
  for (const name of Object.keys(destination.query ?? {})) {
    const value = query[name];
    if (value !== undefined) search.set(name, value);
  }
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}

/**
 * In a browser the address is the page, so it cannot be rewritten before the router reads it: the canonical path when
 * the address of a destination is not already canonical, such as a query value the registry does not declare or allow
 * or a fixed route value in upper case (`/settings/USAGE`), else null. An address of no
 * destination opens app/+not-found.tsx, or a page of its own such as sign-in.
 */
export function webRedirectOf(address: string): string | null {
  const route = resolveRoute(destinations(), address);
  if (!route) return null;
  const at = address.indexOf('?');
  const given = at === -1 ? '' : (address.slice(at + 1).split('#')[0] ?? '');
  const names = [...new URLSearchParams(given).keys()];
  const kept = Object.keys(route.query);
  const isClean = names.length === kept.length && names.every((name) => kept.includes(name));
  const canonical = pathOfRoute(route);
  const path = (at === -1 ? address : address.slice(0, at)).split('#')[0];
  const isCanonicalPath = path === canonical.split('?')[0];
  return isClean && isCanonicalPath ? null : canonical;
}
