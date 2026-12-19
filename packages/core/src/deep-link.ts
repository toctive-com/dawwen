// SPDX-License-Identifier: AGPL-3.0-only
// Links such as dawwen://capture/text. Any app and any web page can open one, so nothing in them is trusted
// (02-architecture §9.7). A link only opens a screen: it never saves or sends anything.
import { z } from 'zod';

const LONGEST = 4096;
/** The characters that RFC 6749 allows in `code` and `state`. */
const token = z.string().regex(/^[ -~]{1,2048}$/);

/** The answer of a sign-in page. The app accepts it only with the `state` that it made itself. */
const callbackSchema = z.union([
  z.object({ state: token, code: token }),
  z.object({ state: token, error: z.string().regex(/^[a-z_]{1,64}$/) }),
]);

/** A wrong value counts as missing, so that the recorder still opens. */
const captureSchema = z
  .object({
    autostart: z
      .literal('1')
      .transform(() => true)
      .optional()
      .catch(undefined),
    source: z
      .string()
      .regex(/^[a-z][a-z-]{0,31}$/)
      .optional()
      .catch(undefined),
    workspace: z.uuid().optional().catch(undefined),
    sig: z
      .string()
      .regex(/^[\w-]{1,128}$/)
      .optional()
      .catch(undefined),
  })
  // The name says that it is only a wish: a web page can write it too. The microphone may start at once only after
  // the app itself has checked where the link comes from, for example with `sig` (F1.1).
  .transform(({ autostart, ...rest }) =>
    autostart ? { ...rest, autostartRequested: true } : rest,
  );

const PATHS = {
  'auth/callback': callbackSchema,
  'oauth/calendar': callbackSchema,
  'capture/voice': captureSchema,
  'capture/text': captureSchema,
  'capture/media': captureSchema,
};
type Paths = typeof PATHS;

export type DeepLink = {
  [Path in keyof Paths]: { path: Path; params: z.output<Paths[Path]> };
}[keyof Paths];

/** Null for everything that is not exactly one of our links. Unknown parameters are dropped. */
export function parseDeepLink(link: string): DeepLink | null {
  if (link.length > LONGEST) return null;
  const [, path = '', query = ''] = /^dawwen:\/\/([a-z/]+)(?:\?([^#]*))?$/.exec(link) ?? [];
  if (!Object.hasOwn(PATHS, path)) return null;
  const given = parseQuery(query);
  if (given === null) return null;
  const params = PATHS[path as keyof Paths].safeParse(given);
  return params.success ? ({ path, params: params.data } as DeepLink) : null;
}

/** Null when a name comes twice, or the text is not valid: two readers could then see two different links. */
function parseQuery(query: string): Record<string, string> | null {
  const values = new Map<string, string>();
  for (const part of query.split('&').filter(Boolean)) {
    const [name = '', ...value] = part.split('=');
    // Nobody needs to encode our names. Another reader could take `st%61te` for a second `state`.
    if (values.has(name) || name.includes('%')) return null;
    try {
      // A plus is a space here: RFC 6749 answers with form encoding.
      values.set(name, decodeURIComponent(value.join('=').replaceAll('+', ' ')));
    } catch {
      return null;
    }
  }
  return Object.fromEntries(values);
}
