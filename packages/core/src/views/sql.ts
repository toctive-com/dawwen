// SPDX-License-Identifier: AGPL-3.0-only
// SQL as fragments: text that only code writes (template literals) and values that only travel as parameters. Nothing
// a query carries is ever spliced into the text, so a `ViewQuery` cannot inject SQL whatever it holds.

/** The two databases a view runs on: PowerSync's SQLite on a device, Postgres on the server. */
export type SqlDialect = 'sqlite' | 'postgres';
export type SqlParam = string | number;
/** A Postgres type for a parameter, so its type never depends on the text around it. SQLite has no casts. */
export type SqlCast = 'uuid' | 'date' | 'timestamptz' | 'int' | 'text';

/**
 * A piece of SQL in template form: `strings` has one more entry than `params`, and parameter `i` sits between
 * `strings[i]` and `strings[i + 1]`.
 */
export interface SqlFragment {
  readonly strings: readonly string[];
  readonly params: readonly SqlParam[];
}

const concat = (parts: readonly SqlFragment[]): SqlFragment => {
  const strings = [''];
  const params: SqlParam[] = [];
  for (const part of parts) {
    const [first = '', ...rest] = part.strings;
    strings[strings.length - 1] += first;
    strings.push(...rest);
    params.push(...part.params);
  }
  return { strings, params };
};

/** Text written in code, such as a column name of `VIEW_COLUMNS`. Never call it with a value from a query. */
export const raw = (text: string): SqlFragment => ({ strings: [text], params: [] });

/** `sql\`a ${fragment} b\``: joins code text and fragments. Only fragments may be interpolated. */
export function sql(strings: TemplateStringsArray, ...parts: SqlFragment[]): SqlFragment {
  return concat(
    strings.flatMap((text, index) =>
      index < parts.length ? [raw(text), parts[index]!] : [raw(text)],
    ),
  );
}

/** Fragments with `separator` (code text) between them. */
export function join(parts: readonly SqlFragment[], separator: string): SqlFragment {
  return concat(parts.flatMap((part, index) => (index === 0 ? [part] : [raw(separator), part])));
}

/** A value as a parameter, typed by `cast` on Postgres. */
export function param(dialect: SqlDialect, value: SqlParam, cast?: SqlCast): SqlFragment {
  return { strings: ['', dialect === 'postgres' && cast ? `::${cast}` : ''], params: [value] };
}

/** The text with positional placeholders: `?` for SQLite, `$1`, `$2`… for Postgres. */
export function toPositional(
  fragment: SqlFragment,
  dialect: SqlDialect,
): { sql: string; params: SqlParam[] } {
  const text = fragment.strings.reduce(
    (out, piece, index) =>
      index === 0 ? piece : `${out}${dialect === 'sqlite' ? '?' : `$${index}`}${piece}`,
    '',
  );
  return { sql: text, params: [...fragment.params] };
}
