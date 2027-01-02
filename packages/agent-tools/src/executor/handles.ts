// SPDX-License-Identifier: AGPL-3.0-only
// Handles, not UUIDs (E3 F3.2 Behavior 3a): the executor turns the handles of a call's arguments into ids before the
// tool runs, and the entity refs of its projection into handles before the model reads it. Where the handles live is a
// `HandleMap` of the conversation: `agent_handles` on the server (T3.2-20), `memoryHandleMap` until then and in tests.
import type { Json } from '@dawwen/core';
import type { z } from 'zod';
import { HANDLE_KINDS, type HandleKind, handleKindOfType } from '../schema/handle.js';
import type { ToolInput } from '../schema/index.js';
import type { ModelError } from './outcome.js';

/** The handles of one conversation: issued once per entity, never reused, resolved only to what they were issued for. */
export interface HandleMap {
  /** The id of a handle issued in this conversation for an entity of this kind, or undefined. */
  resolve: (kind: HandleKind, handle: string) => Promise<string | undefined>;
  /** The handle of an entity: the one it has in this conversation, or the next of its kind. */
  issue: (kind: HandleKind, id: string) => Promise<string>;
}

/** A map held in memory: one conversation of one process. The server's map is `agent_handles` (T3.2-20). */
export function memoryHandleMap(): HandleMap {
  const ids = new Map<string, string>();
  const handles = new Map<string, string>();
  const counts = new Map<HandleKind, number>();
  return {
    resolve: (kind, handle) =>
      Promise.resolve(handle.startsWith(HANDLE_KINDS[kind]) ? ids.get(handle) : undefined),
    issue: (kind, id) => {
      const key = `${kind}:${id}`;
      let handle = handles.get(key);
      if (handle === undefined) {
        const next = (counts.get(kind) ?? 0) + 1;
        counts.set(kind, next);
        handle = `${HANDLE_KINDS[kind]}${next}`;
        handles.set(key, handle);
        ids.set(handle, id);
      }
      return Promise.resolve(handle);
    },
  };
}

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

/** The projection as the model reads it: every entity ref is its handle, issued now when it has none yet. */
export async function withHandles(value: Json, handles: HandleMap): Promise<Json> {
  if (isEntityRef(value)) return handles.issue(value.$handle, value.id);
  if (Array.isArray(value)) {
    const out: Json[] = [];
    for (const element of value) out.push(await withHandles(element, handles));
    return out;
  }
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, Json> = {};
    for (const [key, field] of Object.entries(value)) out[key] = await withHandles(field, handles);
    return out;
  }
  return value;
}

interface Def {
  type?: string;
  shape?: Record<string, z.ZodType>;
  element?: z.ZodType;
  innerType?: z.ZodType;
}
const defOf = (type: z.ZodType): Def => (type as unknown as { def: Def }).def;

type Resolved = { ok: true; value: unknown } | { ok: false; paths: string[] };

/** The value with each handle of the type replaced by its id; the paths of the handles that were never issued. */
async function resolveValue(
  type: z.ZodType,
  value: unknown,
  path: string,
  handles: HandleMap,
): Promise<Resolved> {
  const kind = handleKindOfType(type);
  if (kind !== undefined && typeof value === 'string') {
    const id = await handles.resolve(kind, value);
    return id === undefined ? { ok: false, paths: [path] } : { ok: true, value: id };
  }
  const def = defOf(type);
  if ((def.type === 'nullable' || def.type === 'optional') && def.innerType) {
    return value === null || value === undefined
      ? { ok: true, value }
      : resolveValue(def.innerType, value, path, handles);
  }
  if (def.type === 'array' && def.element && Array.isArray(value)) {
    return resolveAll(
      value.map((element, at) => [String(at), def.element as z.ZodType, element] as const),
      path,
      handles,
      (entries) => entries.map(([, resolved]) => resolved),
    );
  }
  if (def.type === 'object' && def.shape && typeof value === 'object' && value !== null) {
    const shape = def.shape;
    const fields = Object.entries(value as Record<string, unknown>);
    return resolveAll(
      fields.map(([key, field]) => [key, shape[key], field] as const),
      path,
      handles,
      (entries) => Object.fromEntries(entries),
    );
  }
  return { ok: true, value };
}

async function resolveAll(
  entries: readonly (readonly [string, z.ZodType | undefined, unknown])[],
  path: string,
  handles: HandleMap,
  build: (entries: [string, unknown][]) => unknown,
): Promise<Resolved> {
  const out: [string, unknown][] = [];
  const missing: string[] = [];
  for (const [key, type, value] of entries) {
    const at = path === '' ? key : `${path}.${key}`;
    const resolved: Resolved = type
      ? await resolveValue(type, value, at, handles)
      : { ok: true, value };
    if (resolved.ok) out.push([key, resolved.value]);
    else missing.push(...resolved.paths);
  }
  return missing.length > 0 ? { ok: false, paths: missing } : { ok: true, value: build(out) };
}

/**
 * The validated input with its handles resolved to ids, or the `unknown_handle` error naming the paths of the handles
 * this conversation never issued (a made-up one, or one of another kind). Nothing runs then.
 */
export async function resolveHandles(
  input: ToolInput,
  value: Record<string, unknown>,
  handles: HandleMap,
): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; error: ModelError }> {
  const resolved = await resolveValue(input, value, '', handles);
  if (resolved.ok) return { ok: true, value: resolved.value as Record<string, unknown> };
  return {
    ok: false,
    error: {
      code: 'unknown_handle',
      message: 'A handle of the call was not given in this conversation.',
      hint: 'Use only handles from earlier results, or look the thing up first with a read tool.',
      fields: resolved.paths.slice(0, 10),
    },
  };
}
