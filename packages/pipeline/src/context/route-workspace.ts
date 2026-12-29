// SPDX-License-Identifier: AGPL-3.0-only
// The context of `route.workspace` (03-ai §1.2, F2.6 Behavior 1 (d)): workspaces and projects as handles `W<n>` / `J<n>`
// (§5.3 rule 1), the owner's recent corrections, and the note in a delimited block (§7.3 rules 3 and 6). The answer's
// handles become ids here again; an unknown handle becomes null with confidence 0, so no invented id reaches the database.
import { randomBytes } from 'node:crypto';
import { loadPrompt, type Message, type Prompt, renderPrompt, type RouteResult } from '@dawwen/ai';

export const ROUTE_PROMPT_VERSION = '1';

/** 03-ai §5.5: at most 40 projects and 4 corrections; the caller orders both, most relevant first. */
export const MAX_PROJECTS = 40;
export const MAX_CORRECTIONS = 4;
const MAX_TERMS = 12;
const MAX_CORRECTION_TEXT = 120;

export interface RouteProject {
  id: string;
  name: string;
  /** Owner-provenance or confirmed aliases only (F2.6 Behavior 5): the caller filters them. */
  aliases: readonly string[];
}

export interface RouteWorkspace {
  id: string;
  kind: 'business' | 'personal';
  name: string;
  nameEn: string | null;
  /** From `entity_aliases`, owner-provenance or confirmed only, strongest first. */
  aliases: readonly string[];
  /** `workspaces.vocabulary`, strongest first. */
  vocabulary: readonly string[];
  projects: readonly RouteProject[];
}

export interface RouteCorrection {
  /** The start of the corrected note. */
  text: string;
  /** Workspace ids. */
  routedTo: string;
  correctedTo: string;
  /** Project id, or null. */
  project: string | null;
  /** Corrections of someone else's text never become examples (§5.5 few-shots). */
  provenance: 'self' | 'external' | 'mixed';
}

export interface RouteInput {
  text: string;
  /** Of the capture (02 §2.5). Anything but `self` goes into the `<external_content>` block. */
  provenance: 'self' | 'external' | 'mixed';
  workspaces: readonly RouteWorkspace[];
  recentCorrections: readonly RouteCorrection[];
}

export interface RouteHandles {
  /** Handle → workspace id. */
  workspaces: ReadonlyMap<string, string>;
  /** Handle → project id and the handle of its workspace. */
  projects: ReadonlyMap<string, { id: string; workspace: string }>;
}

export interface RouteRequest {
  messages: Message[];
  handles: RouteHandles;
  /** For `ChatRequest.thirdParty`: the note is someone else's text, so only providers that keep nothing get it. */
  thirdParty: boolean;
  promptVersion: string;
}

export interface RouteDecision {
  workspaceId: string | null;
  projectId: string | null;
  confidence: number;
  reason: string;
  /** Handles of the answer that were not in the request (the hallucinated-reference metric, 03-ai §6.4). */
  unknownHandles: string[];
}

let cached: Prompt | undefined;
const prompt = () => (cached ??= loadPrompt('route.workspace', ROUTE_PROMPT_VERSION));

/** One line per entity: the separators of the format never appear inside a value. */
const clean = (value: string) =>
  value
    .replace(/[\r\n|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const terms = (values: readonly string[]) =>
  values
    .slice(0, MAX_TERMS)
    .map((value) => clean(value.replace(/[,،]/g, ' ')))
    .filter(Boolean)
    .join(', ');

/** A boundary that does not occur in the text (§7.3 rule 3). */
function boundary(text: string, random: () => string): string {
  for (;;) {
    const id = random();
    if (!text.includes(id)) return id;
  }
}

export interface RenderOptions {
  /** For tests: the random part of the delimiter. */
  random?: () => string;
}

export function renderRouteRequest(input: RouteInput, options: RenderOptions = {}): RouteRequest {
  const workspaces = new Map<string, string>();
  const projects = new Map<string, { id: string; workspace: string }>();
  const handleOf = new Map<string, string>();
  const workspaceLines: string[] = [];
  const projectLines: string[] = [];

  for (const workspace of input.workspaces) {
    const handle = `W${String(workspaces.size + 1)}`;
    workspaces.set(handle, workspace.id);
    handleOf.set(workspace.id, handle);
    workspaceLines.push(
      [
        handle,
        workspace.kind,
        clean(workspace.name),
        workspace.nameEn ? clean(workspace.nameEn) : '-',
        `aliases: ${terms(workspace.aliases)}`,
        `vocabulary: ${terms(workspace.vocabulary)}`,
      ].join('|'),
    );
    for (const project of workspace.projects) {
      if (projects.size >= MAX_PROJECTS) break;
      const projectHandle = `J${String(projects.size + 1)}`;
      projects.set(projectHandle, { id: project.id, workspace: handle });
      handleOf.set(project.id, projectHandle);
      projectLines.push(
        [projectHandle, handle, clean(project.name), `aliases: ${terms(project.aliases)}`].join(
          '|',
        ),
      );
    }
  }

  const corrections = input.recentCorrections
    .filter(({ provenance, routedTo, correctedTo, project }) => {
      if (provenance !== 'self') return false;
      if (!handleOf.has(routedTo) || !handleOf.has(correctedTo)) return false;
      return (
        project === null ||
        projects.get(handleOf.get(project) ?? '')?.workspace === handleOf.get(correctedTo)
      );
    })
    .slice(0, MAX_CORRECTIONS)
    .map((correction) =>
      JSON.stringify({
        text: clean(correction.text).slice(0, MAX_CORRECTION_TEXT),
        routed_to: handleOf.get(correction.routedTo),
        corrected_to: handleOf.get(correction.correctedTo),
        project: correction.project === null ? null : handleOf.get(correction.project),
      }),
    );

  const system = renderPrompt(prompt(), {
    workspaces: workspaceLines.join('\n'),
    projects: projectLines.join('\n') || '(none)',
    recent_corrections: corrections.join('\n') || '(none)',
  });
  const thirdParty = input.provenance !== 'self';
  const tag = thirdParty ? 'external_content' : 'note';
  const id = boundary(input.text, options.random ?? (() => randomBytes(8).toString('hex')));
  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: `<${tag} id="${id}">\n${input.text}\n</${tag} id="${id}">` },
    ],
    handles: { workspaces, projects },
    thirdParty,
    promptVersion: ROUTE_PROMPT_VERSION,
  };
}

/**
 * Text that the explanation must never carry (§7.3 rule 6): a link, an email address, or a run of 7 or more digits,
 * also in Arabic-Indic or Persian digits and with separators. The shared canonical form of T3.4-93 replaces this.
 */
const UNSAFE = [
  /(?:https?:\/\/|www\.)\S+/i,
  /\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|eg|co|io|me|info|biz)\b/i,
  /[\w.+-]+@[\w-]+\.[\w.-]+/,
  /(?:[0-9\u0660-\u0669\u06f0-\u06f9][\s().\-/]*){7,}/,
];

/** Maps the handles of the answer back to ids. */
export function resolveRouteAnswer(answer: RouteResult, handles: RouteHandles): RouteDecision {
  const unknownHandles: string[] = [];
  const workspaceId = handles.workspaces.get(answer.workspace) ?? null;
  if (workspaceId === null) unknownHandles.push(answer.workspace);
  let projectId: string | null = null;
  if (answer.project !== null) {
    const project = handles.projects.get(answer.project);
    if (project === undefined) unknownHandles.push(answer.project);
    // A project of another workspace is dropped, not trusted over the workspace.
    else if (project.workspace === answer.workspace) projectId = project.id;
  }
  return {
    workspaceId,
    projectId: workspaceId === null ? null : projectId,
    confidence: workspaceId === null ? 0 : answer.confidence,
    reason: UNSAFE.some((pattern) => pattern.test(answer.reason)) ? '' : answer.reason,
    unknownHandles,
  };
}
