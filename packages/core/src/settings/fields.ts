// SPDX-License-Identifier: AGPL-3.0-only
// How a group of settings is described, read and changed. A row keeps only what the user changed, so a better default
// reaches everybody who never touched the setting.
import { z } from 'zod';
import type { Json } from '../commands/repo.js';

type JsonObject = Record<string, Json>;

/** One value that is always replaced as a whole. */
export interface ValueField<T extends Json = Json> {
  kind: 'value';
  schema: z.ZodType<T>;
  default: T;
  /** What `settings.update` accepts. Null: nothing, because a change needs a fresh sign-in (§4.2). */
  change: z.ZodType<T> | null;
  /**
   * Applied to an accepted change before it is stored, for a rule that the wire schema cannot tighten because apps
   * that are not updated yet still upload the wider values (docs/commands.md), such as a floor.
   */
  store?(change: T): T;
}
/** Fields with known names. Changes of different ones on two devices both survive. */
export interface ObjectField<F extends Fields = Fields> {
  kind: 'object';
  fields: F;
}
/** Entries whose names are data, such as the id of a card. Also merged one by one. */
export interface MapField<T extends Json = Json> {
  kind: 'map';
  key: z.ZodType<string>;
  value: z.ZodType<T>;
}
export interface Fields {
  readonly [name: string]: ValueField | ObjectField | MapField;
}

type ValueOf<F> =
  F extends ValueField<infer T>
    ? T
    : F extends ObjectField<infer Inner>
      ? Settings<Inner>
      : F extends MapField<infer T>
        ? Record<string, T>
        : never;
/** All the settings of a group, with the defaults filled in. */
export type Settings<F extends Fields> = { [Name in keyof F]: ValueOf<F[Name]> };

type PatchValue<F> =
  F extends ValueField<infer T>
    ? T | null
    : F extends ObjectField<infer Inner>
      ? Patch<Inner>
      : F extends MapField<infer T>
        ? Record<string, T | null>
        : never;
/** The changes of a group. Null goes back to the default, or removes the entry of a map. */
export type Patch<F extends Fields> = { [Name in keyof F]?: PatchValue<F[Name]> | undefined };

export const value = <T extends Json>(
  schema: z.ZodType<T>,
  fallback: NoInfer<T>,
): ValueField<T> => ({ kind: 'value', schema, default: fallback, change: schema });

/** A setting that `settings.update` may change only to `change`, if at all. */
export const guarded = <T extends Json>(
  schema: z.ZodType<T>,
  fallback: NoInfer<T>,
  change: z.ZodType<NoInfer<T>> | null = null,
): ValueField<T> => ({ kind: 'value', schema, default: fallback, change });

export const object = <const F extends Fields>(fields: F): ObjectField<F> => ({
  kind: 'object',
  fields,
});

export const map = <T extends Json>(key: z.ZodType<string>, entry: z.ZodType<T>): MapField<T> => ({
  kind: 'map',
  key,
  value: entry,
});

const isObject = (stored: unknown): stored is JsonObject =>
  typeof stored === 'object' && stored !== null && !Array.isArray(stored);

const ownValue = (stored: JsonObject, name: string) =>
  Object.hasOwn(stored, name) ? stored[name] : undefined;

/** Accepts anything: a newer app may have stored a value that this one does not know. The default then applies. */
export function readFields<F extends Fields>(fields: F, stored: unknown): Settings<F> {
  const source = isObject(stored) ? stored : {};
  const read = (field: Fields[string], raw: Json | undefined): Json => {
    if (field.kind === 'object') return readFields(field.fields, raw);
    if (field.kind === 'value') {
      const parsed = field.schema.safeParse(raw);
      // A copy, so that nobody can change the default.
      return parsed.success ? parsed.data : (JSON.parse(JSON.stringify(field.default)) as Json);
    }
    const entries = Object.entries(isObject(raw) ? raw : {}).flatMap(([key, entry]) => {
      const parsed = field.value.safeParse(entry);
      return field.key.safeParse(key).success && parsed.success ? [[key, parsed.data]] : [];
    });
    return Object.fromEntries(entries) as JsonObject;
  };
  return Object.fromEntries(
    Object.entries(fields).map(([name, field]) => [name, read(field, ownValue(source, name))]),
  ) as Settings<F>;
}

/**
 * The schema of a change. Unknown fields are refused, and so are guarded ones unless `guarded`: then the command that
 * accepts them needs a step-up (§4.2).
 */
export function patchSchema<F extends Fields>(
  fields: F,
  options: { guarded?: boolean } = {},
): z.ZodType<Patch<F>> {
  return (objectPatch(fields, options) ?? z.never()) as unknown as z.ZodType<Patch<F>>;
}

/** Undefined when nothing in `fields` may change: such an object is left out of the patch, not offered empty. */
function objectPatch(fields: Fields, { guarded = false }: { guarded?: boolean }) {
  const schemaOf = (field: Fields[string]): z.ZodType | undefined => {
    if (field.kind === 'value') return (guarded ? field.schema : field.change)?.nullable();
    if (field.kind === 'object') return objectPatch(field.fields, { guarded });
    return z.record(field.key, field.value.nullable()).refine(hasEntries);
  };
  const shape = Object.entries(fields).flatMap(([name, field]) => {
    const schema = schemaOf(field);
    return schema ? [[name, schema.optional()]] : [];
  });
  if (shape.length === 0) return undefined;
  return z.strictObject(Object.fromEntries(shape) as z.ZodRawShape).refine(hasEntries);
}

const hasEntries = (patch: object) => Object.keys(patch).length > 0;

/** Keeps what it does not know, because a newer app may have written it. */
export function mergeFields(fields: Fields, stored: unknown, patch: JsonObject): JsonObject {
  const merged = isObject(stored) ? { ...stored } : {};
  for (const [name, change] of Object.entries(patch)) {
    const kind = fields[name]?.kind;
    if (change === null || change === undefined) {
      delete merged[name];
    } else if (kind === 'object' || kind === 'map') {
      const field = fields[name];
      const inner = field?.kind === 'object' ? field.fields : {};
      merged[name] = mergeFields(inner, ownValue(merged, name), change as JsonObject);
    } else {
      const field = fields[name];
      merged[name] = field?.kind === 'value' && field.store ? field.store(change) : change;
    }
  }
  return merged;
}
