// SPDX-License-Identifier: AGPL-3.0-only
// Links to destinations: `dawwen://people?filter=waiting` on a phone, the same path on the web and as an app link on
// https://dawwen.toctive.com (D-014). Any app or page can make one, so a link only chooses a screen; its values are checked
// here and wrong ones dropped (02-architecture §9.7). Capture links and sign-in answers are `parseDeepLink`.
import { APP_HOST, APP_SCHEME, type Destination } from './destinations.js';

const LONGEST = 2048;
/** An id in a path: our UUIDs, which are lower case (`createIdGenerator`). */
const SEGMENT = /^[A-Za-z0-9-]{1,64}$/;
const TEXT_MAX = 500;

export interface ResolvedRoute {
  destination: Destination;
  /** The `:name` parts of the route. */
  params: Record<string, string>;
  /** The query parameters the destination declares, with allowed values only. */
  query: Record<string, string>;
}

/**
 * The destination of a link, a web address on the app's own host, or a path. Null when no registered destination has
 * that path (Behavior 2 edge case: the app then opens Today and says the place does not exist yet).
 */
export function resolveRoute(
  destinations: readonly Destination[],
  link: string,
): ResolvedRoute | null {
  const parts = splitLink(link);
  if (!parts) return null;
  const segments = parts.path.split('/').filter(Boolean);
  for (const destination of destinations) {
    const params = matchRoute(destination, segments);
    if (params) return { destination, params, query: readQuery(destination, parts.query) };
  }
  return null;
}

/**
 * The path of a link in the forms `resolveRoute` reads, without query or fragment and without a trailing slash; null for
 * a link of another scheme or host, or a longer one than any of ours.
 */
export function linkPath(link: string): string | null {
  return splitLink(link)?.path ?? null;
}

function splitLink(link: string): { path: string; query: string } | null {
  if (link.length > LONGEST) return null;
  let rest: string;
  if (link.startsWith(`${APP_SCHEME}://`)) rest = `/${link.slice(APP_SCHEME.length + 3)}`;
  else if (link.startsWith(`https://${APP_HOST}/`)) rest = link.slice(`https://${APP_HOST}`.length);
  else if (link.startsWith('/')) rest = link;
  else return null;
  const [beforeHash = ''] = rest.split('#');
  const at = beforeHash.indexOf('?');
  const path = at === -1 ? beforeHash : beforeHash.slice(0, at);
  return {
    path: path.replace(/\/+$/, '') || '/',
    query: at === -1 ? '' : beforeHash.slice(at + 1),
  };
}

function matchRoute(destination: Destination, segments: string[]): Record<string, string> | null {
  const parts = destination.route.split('/').filter(Boolean);
  if (parts.length !== segments.length) return null;
  const params: Record<string, string> = {};
  for (const [index, part] of parts.entries()) {
    const segment = segments[index] ?? '';
    if (part.startsWith(':')) {
      const name = part.slice(1);
      const allowed = destination.params?.[name];
      // A fixed value is a lower-case word and an id a lower-case UUID, so `settings/USAGE` is `settings/usage` and an id
      // written in upper case is the same id: the databases compare ids by their bytes.
      const value = segment.toLowerCase();
      if (allowed ? !allowed.includes(value) : !SEGMENT.test(value)) return null;
      params[name] = value;
    } else if (part !== segment) return null;
  }
  return params;
}

function readQuery(destination: Destination, query: string): Record<string, string> {
  const allowed = destination.query ?? {};
  const values: Record<string, string> = {};
  const seen = new Set<string>();
  for (const pair of query.split('&').filter(Boolean)) {
    const [name = '', ...rest] = pair.split('=');
    // A name given twice could mean two different things to two readers: neither counts.
    if (seen.has(name)) {
      delete values[name];
      continue;
    }
    seen.add(name);
    const rule = Object.hasOwn(allowed, name) ? allowed[name] : undefined;
    if (!rule) continue;
    let value: string;
    try {
      value = decodeURIComponent(rest.join('=').replaceAll('+', ' '));
    } catch {
      continue;
    }
    if (rule === 'text' ? value.length <= TEXT_MAX : rule.includes(value)) values[name] = value;
  }
  return values;
}

/** One row of the generated deep-link table (docs/navigation.md). */
export interface DeepLinkRow {
  id: string;
  deepLink: string;
  webLink: string;
  owner: string;
  milestone: string;
}

/** Every registered destination with its links, in route-map order. */
export function deepLinkTable(destinations: readonly Destination[]): DeepLinkRow[] {
  return destinations.map((d) => {
    const query = Object.entries(d.query ?? {})
      .map(([name, rule]) => `${name}=${rule === 'text' ? '' : rule.join('|')}`)
      .join('&');
    const suffix = `${d.route}${query ? `?${query}` : ''}`;
    return {
      id: d.id,
      deepLink: `${APP_SCHEME}:/${suffix}`,
      webLink: `https://${APP_HOST}${suffix}`,
      owner: d.owner,
      milestone: d.milestone,
    };
  });
}

/**
 * The paths that open the app instead of the browser (iOS `applinks` components, Android intent filters): each route,
 * and `/*` under it for a route with a parameter. The emailed sign-in link (`/auth/*`, T0.4-05) comes first.
 */
export function appLinkPaths(destinations: readonly Destination[]): string[] {
  const paths = destinations.map((d) => {
    const at = d.route.indexOf('/:');
    return at === -1 ? d.route : `${d.route.slice(0, at)}/*`;
  });
  return ['/auth/*', ...new Set(paths)];
}
