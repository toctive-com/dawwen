// SPDX-License-Identifier: AGPL-3.0-only
// Handles, not UUIDs (E3 F3.2 Behavior 3a, T3.2-20): the executor turns the handles of a call's arguments into ids before
// the tool runs, and the entity refs of its projection into handles before the model reads it. The map of a
// conversation is `agent_handles` (`agentHandleMap`), so a handle resolves after a pause, on any replica and for the
// whole history window. Tests may hold one in memory (`memoryHandleMap` of `@dawwen/agent-tools/testing`).
//
// Rejections are of two kinds, counted apart on the F0.8 dashboard: `malformed_id` (a raw UUID, a title, another
// format, a handle of another kind: the tool's schema refuses it) and `hallucinated_ref` (a well-formed handle of the
// right kind that this conversation never issued). Nothing runs after either.
import {
  CANONICAL_HANDLE,
  HANDLE_KINDS,
  type HandleEntity,
  type HandleKind,
  type HandleRejection,
  type Json,
} from '@dawwen/core';
import {
  entityKeyOf,
  type HandleEntityKey,
  type HandleScope,
  issueHandles,
  type IssuedHandle,
  lookupHandles,
  type Transaction,
} from '@dawwen/db';
import type { z } from 'zod';
import { handleKindOfType } from '../schema/handle.js';
import type { ToolInput } from '../schema/index.js';
import type { ModelError } from './outcome.js';

/** The handles of one conversation: issued once per entity, never reused, resolved only to what they were issued for. */
export interface HandleMap {
  /** What these strings stand for, among the handles issued in this conversation; others are not in the map. */
  lookup: (tx: Transaction, handles: readonly string[]) => Promise<Map<string, IssuedHandle>>;
  /**
   * The handle of each entity (keys are `entityKeyOf`): the one it has in this conversation, or the next of its kind,
   * issued now with this taint.
   */
  issueAll: (
    tx: Transaction,
    entities: readonly HandleEntityKey[],
    options: { tainted: boolean },
  ) => Promise<Map<string, string>>;
}

/** The map of a conversation in `agent_handles` (02 §2.9): the one the server uses. */
export const agentHandleMap = (scope: HandleScope): HandleMap => ({
  lookup: (tx, handles) => lookupHandles(tx, scope.conversationId, handles),
  issueAll: (tx, entities, options) => issueHandles(tx, scope, entities, options),
});

/**
 * How a projection names an entity (Behavior 6): `entityRef('person', id)`. The executor shows the model its handle
 * (`P3`) instead, so no UUID reaches a model-facing result.
 */
export interface EntityRef {
  $handle: HandleKind;
  id: string;
}

export const entityRef = (kind: HandleKind, id: string): Json => ({ $handle: kind, id });

const isEntityRef = (value: unknown): value is EntityRef => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  const { $handle, id } = value as Partial<EntityRef>;
  return (
    keys.length === 2 &&
    typeof $handle === 'string' &&
    Object.hasOwn(HANDLE_KINDS, $handle) &&
    typeof id === 'string'
  );
};

function collectRefs(value: Json, into: EntityRef[]): void {
  if (isEntityRef(value)) into.push(value);
  else if (Array.isArray(value)) for (const element of value) collectRefs(element, into);
  else if (typeof value === 'object' && value !== null) {
    for (const field of Object.values(value)) collectRefs(field, into);
  }
}

function replaceRefs(value: Json, handles: ReadonlyMap<string, string>): Json {
  if (isEntityRef(value))
    return handles.get(entityKeyOf({ kind: value.$handle, id: value.id })) ?? null;
  if (Array.isArray(value)) return value.map((element) => replaceRefs(element, handles));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => [key, replaceRefs(field, handles)]),
    );
  }
  return value;
}

/** A projection as the model reads it, and the entities behind its handles (the `ui` of the SSE event). */
export interface WithHandles {
  value: Json;
  entities: HandleEntity[];
}

/**
 * The projection as the model reads it: every entity ref is its handle, issued now when it has none yet, with the taint
 * of the result it is shown in (the flag is kept from the first issue only).
 */
export async function withHandles(
  value: Json,
  handles: HandleMap,
  tx: Transaction,
  { tainted }: { tainted: boolean },
): Promise<WithHandles> {
  const refs: EntityRef[] = [];
  collectRefs(value, refs);
  const keys = refs.map(({ $handle, id }) => ({ kind: $handle, id }));
  const issued = await handles.issueAll(tx, keys, { tainted });
  return {
    value: replaceRefs(value, issued),
    entities: entitiesOf(
      keys.map((key) => ({ ...key, handle: issued.get(entityKeyOf(key)) ?? '' })),
    ),
  };
}

/** Each entity once, in the order first shown. */
const entitiesOf = (all: readonly HandleEntity[]): HandleEntity[] => [
  ...new Map(
    all.filter(({ handle }) => handle !== '').map((entity) => [entity.handle, entity]),
  ).values(),
];

interface Def {
  type?: string;
  shape?: Record<string, z.ZodType>;
  element?: z.ZodType;
  innerType?: z.ZodType;
}
const defOf = (type: z.ZodType): Def => (type as unknown as { def: Def }).def;

/** The type at a path of a schema, through objects, arrays, nullables and optionals; undefined off the schema. */
function typeAt(type: z.ZodType, path: readonly PropertyKey[]): z.ZodType | undefined {
  const def = defOf(type);
  if ((def.type === 'nullable' || def.type === 'optional') && def.innerType) {
    return typeAt(def.innerType, path);
  }
  const [head, ...rest] = path;
  if (head === undefined) return type;
  if (def.type === 'array' && def.element && typeof head === 'number') {
    return typeAt(def.element, rest);
  }
  if (def.type === 'object' && def.shape && typeof head === 'string') {
    const field = def.shape[head];
    return field ? typeAt(field, rest) : undefined;
  }
  return undefined;
}

/** The containers the handle walkers descend into; every other wrapper of a handle would hide it from them. */
const WALKED = new Set(['object', 'array', 'nullable', 'optional']);

const isZodType = (value: unknown): value is z.ZodType =>
  typeof value === 'object' && value !== null && 'def' in value && '_zod' in value;

/** The zod types directly inside a definition: fields, elements, options, inner types… */
function childrenOf(def: object): z.ZodType[] {
  return Object.values(def).flatMap((value: unknown) => {
    if (isZodType(value)) return [value];
    if (Array.isArray(value)) return value.filter(isZodType);
    if (typeof value === 'object' && value !== null && !isZodType(value)) {
      return Object.values(value).filter(isZodType);
    }
    return [];
  });
}

const hasHandle = (type: z.ZodType, seen = new Set<object>()): boolean => {
  if (handleKindOfType(type) !== undefined) return true;
  const def = defOf(type);
  if (seen.has(def)) return false;
  seen.add(def);
  return childrenOf(def).some((child) => hasHandle(child, seen));
};

/**
 * The paths of the schema where a handle sits inside a wrapper the executor does not walk (a union, record, tuple,
 * default, pipe…): its value would reach the command unresolved. Every tool input must have none (registry.test.ts).
 */
export function hiddenHandlePaths(type: z.ZodType, path = ''): string[] {
  if (handleKindOfType(type) !== undefined) return [];
  const def = defOf(type);
  const kind = def.type ?? 'unknown';
  if (!WALKED.has(kind)) return hasHandle(type) ? [`${path || '(input)'} (${kind})`] : [];
  const at = (key: string) => (path === '' ? key : `${path}.${key}`);
  if (kind === 'object') {
    return Object.entries(def.shape ?? {}).flatMap(([key, field]) =>
      hiddenHandlePaths(field, at(key)),
    );
  }
  const inner = kind === 'array' ? def.element : def.innerType;
  return inner ? hiddenHandlePaths(inner, kind === 'array' ? at('*') : path) : [];
}

/**
 * The paths of a failed parse that are entity arguments: each is a `malformed_id` (the value is no handle of its kind).
 * Empty when the arguments failed for other reasons only.
 */
export function malformedHandlePaths(
  input: ToolInput,
  issues: readonly { path: readonly PropertyKey[] }[],
): string[] {
  return issues.flatMap(({ path }) => {
    const type = typeAt(input, path);
    return type && handleKindOfType(type) !== undefined ? [path.map(String).join('.')] : [];
  });
}

/** One handle argument: where it is, the kind it must be, and the string the model gave. */
interface HandleArg {
  path: string;
  kind: HandleKind;
  handle: string;
}

/** The handle arguments of a parsed value, by the schema. */
function handleArgsOf(type: z.ZodType, value: unknown, path: string, into: HandleArg[]): void {
  const kind = handleKindOfType(type);
  if (kind !== undefined) {
    if (typeof value === 'string') into.push({ path, kind, handle: value });
    return;
  }
  const def = defOf(type);
  const at = (key: string) => (path === '' ? key : `${path}.${key}`);
  if ((def.type === 'nullable' || def.type === 'optional') && def.innerType) {
    if (value !== null && value !== undefined) handleArgsOf(def.innerType, value, path, into);
  } else if (def.type === 'array' && def.element && Array.isArray(value)) {
    value.forEach((element, index) => {
      handleArgsOf(def.element as z.ZodType, element, at(String(index)), into);
    });
  } else if (def.type === 'object' && def.shape && typeof value === 'object' && value !== null) {
    for (const [key, field] of Object.entries(value as Record<string, unknown>)) {
      const fieldType = def.shape[key];
      if (fieldType) handleArgsOf(fieldType, field, at(key), into);
    }
  }
}

/** The value with each handle argument replaced by its id (paths as `handleArgsOf` writes them). */
function replaceArgs(
  type: z.ZodType,
  value: unknown,
  path: string,
  ids: ReadonlyMap<string, string>,
): unknown {
  if (handleKindOfType(type) !== undefined)
    return typeof value === 'string' ? ids.get(path) : value;
  const def = defOf(type);
  const at = (key: string) => (path === '' ? key : `${path}.${key}`);
  if ((def.type === 'nullable' || def.type === 'optional') && def.innerType) {
    return value === null || value === undefined
      ? value
      : replaceArgs(def.innerType, value, path, ids);
  }
  if (def.type === 'array' && def.element && Array.isArray(value)) {
    return value.map((element, index) =>
      replaceArgs(def.element as z.ZodType, element, at(String(index)), ids),
    );
  }
  if (def.type === 'object' && def.shape && typeof value === 'object' && value !== null) {
    const shape = def.shape;
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, field]) => {
        const fieldType = shape[key];
        return [key, fieldType ? replaceArgs(fieldType, field, at(key), ids) : field];
      }),
    );
  }
  return value;
}

export type ResolvedHandles =
  | {
      ok: true;
      value: Record<string, unknown>;
      /** The entities the arguments name (the `ui` of the SSE `tool.call`). */
      entities: HandleEntity[];
      /** A handle of the arguments was first shown in a tainted result: a write must ask the owner (02 §9.3.1). */
      tainted: boolean;
    }
  | { ok: false; error: ModelError; rejection: HandleRejection | null };

const MAX_FIELDS = 10;

/** The refusal of arguments whose entity fields hold no handle of their kind (`malformed_id`). */
export const malformedHandleError = (
  code: 'unknown_handle' | 'invalid_args',
  fields: readonly string[],
): ModelError => ({
  code,
  message:
    code === 'unknown_handle'
      ? 'An entity argument is not a handle: ids, titles and names are not accepted.'
      : 'The arguments do not match the schema, and an entity argument is not a handle.',
  hint: 'Pass the handle from an earlier result, like I12 from items.list or P3 from people.search; look the thing up first if you have none.',
  fields: fields.slice(0, MAX_FIELDS),
});

/**
 * The validated input with its handles resolved to ids. A well-formed handle this conversation never issued is the
 * `unknown_handle` error naming its path (`hallucinated_ref`); one whose entity was purged since is `not_found`. Nothing
 * runs then.
 */
export async function resolveHandles(
  input: ToolInput,
  value: Record<string, unknown>,
  handles: HandleMap,
  tx: Transaction,
): Promise<ResolvedHandles> {
  const args: HandleArg[] = [];
  handleArgsOf(input, value, '', args);
  const issued = await handles.lookup(tx, [...new Set(args.map(({ handle }) => handle))]);
  const ids = new Map<string, string>();
  const unknown: string[] = [];
  const wrongKind: string[] = [];
  const gone: string[] = [];
  const entities: HandleEntity[] = [];
  let tainted = false;
  for (const { path, kind, handle } of args) {
    const found = issued.get(handle);
    if (!found) {
      // The schema checked the kind's pattern; `I0` or `I01` pass it but are no handle the allocator writes.
      (CANONICAL_HANDLE.test(handle) ? unknown : wrongKind).push(path);
    } else if (found.kind !== kind) wrongKind.push(path);
    else if (found.id === null) gone.push(path);
    else {
      ids.set(path, found.id);
      entities.push({ handle, kind, id: found.id });
      tainted ||= found.tainted;
    }
  }
  if (wrongKind.length > 0) {
    return {
      ok: false,
      error: malformedHandleError('unknown_handle', wrongKind),
      rejection: 'malformed_id',
    };
  }
  if (unknown.length > 0) {
    return {
      ok: false,
      rejection: 'hallucinated_ref',
      error: {
        code: 'unknown_handle',
        message: 'A handle of the call was not given in this conversation.',
        hint: 'Use only handles from earlier results, or look the thing up first with a read tool.',
        fields: unknown.slice(0, MAX_FIELDS),
      },
    };
  }
  if (gone.length > 0) {
    return {
      ok: false,
      rejection: null,
      error: {
        code: 'not_found',
        message: 'Something the call names no longer exists.',
        hint: 'Look it up again with a read tool and use what it returns.',
        fields: gone.slice(0, MAX_FIELDS),
      },
    };
  }
  return {
    ok: true,
    value: replaceArgs(input, value, '', ids) as Record<string, unknown>,
    entities: entitiesOf(entities),
    tainted,
  };
}
