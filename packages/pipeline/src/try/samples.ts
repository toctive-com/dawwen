// SPDX-License-Identifier: AGPL-3.0-only
// The stored synthetic samples of "Try this model" (F0.9 AI models, 03-ai §1.7): made-up notes of a made-up owner, never
// real data (D-006, public repo), with the request each one makes and an answer recorded by hand for the fake provider
// (`AI_FAKE=1`, tests). Only tasks whose prompt and context builder exist have samples; the others offer no try yet.
import {
  type CleanupResult,
  cleanupResultSchema,
  type Message,
  type RouteResult,
  routeResultSchema,
  type TaskKey,
} from '@dawwen/ai';
import type { z } from 'zod';
import {
  renderRouteRequest,
  resolveRouteAnswer,
  type RouteWorkspace,
} from '../context/route-workspace.js';
import { type CleanupInput, renderCleanupRequest } from '../context/text-cleanup.js';

export interface TrySample {
  /** Stable: the request names it. */
  id: string;
  task: TaskKey;
  /** The note as the owner sees it. */
  text: string;
  source: 'voice' | 'typed';
}

export interface TryRequest {
  messages: Message[];
  /** Always false: the samples are the made-up owner's own words. */
  thirdParty: boolean;
  output: { name: string; schema: z.ZodType<unknown> };
  /** One line for the side-by-side view, from an answer that passed `output.schema`. */
  summarize: (answer: unknown) => string;
  /** The JSON answer the fake provider gives for this sample, written by hand (not from a live call). */
  recorded: string;
}

interface CleanupSample extends TrySample {
  task: 'text.cleanup';
  vocabulary: CleanupInput['vocabulary'];
  recorded: CleanupResult;
}

interface RouteSample extends TrySample {
  task: 'route.workspace';
  recorded: RouteResult;
}

/** A made-up owner with a restaurant, a clinic and a personal space: the same world as the routing fixtures. */
const WORKSPACES: readonly RouteWorkspace[] = [
  {
    id: 'ws-restaurant',
    kind: 'business',
    name: 'مطعم الشيخ زايد',
    nameEn: 'Zayed Kitchen',
    aliases: ['المطعم', 'zayed'],
    vocabulary: ['المنيو', 'الشيف', 'الطلبية', 'الدليفري'],
    projects: [{ id: 'pr-ramadan-menu', name: 'منيو رمضان', aliases: ['منيو الشهر'] }],
  },
  {
    id: 'ws-clinic',
    kind: 'business',
    name: 'عيادة الأسنان',
    nameEn: 'Dental Clinic',
    aliases: ['العيادة', 'clinic'],
    vocabulary: ['الحجوزات', 'الكشف', 'التعقيم'],
    projects: [{ id: 'pr-clinic-license', name: 'تجديد الترخيص', aliases: ['الترخيص'] }],
  },
  {
    id: 'ws-personal',
    kind: 'personal',
    name: 'شخصي',
    nameEn: 'Personal',
    aliases: ['البيت'],
    vocabulary: ['النادي'],
    projects: [],
  },
];

const CLEANUP: readonly CleanupSample[] = [
  {
    id: 'cleanup-fillers',
    task: 'text.cleanup',
    source: 'voice',
    text: 'آآ يعني لازم اكلم المورد بكره عشان ال الطلبيه بتاعة المنيو',
    vocabulary: [],
    recorded: {
      clean: 'لازم أكلم المورد بكرة عشان الطلبية بتاعة المنيو.',
      franco_spans: [],
      replacements: [
        { raw: 'آآ يعني', clean: '', kind: 'filler' },
        { raw: 'اكلم', clean: 'أكلم', kind: 'spelling' },
        { raw: 'بكره', clean: 'بكرة', kind: 'spelling' },
        { raw: 'ال الطلبيه', clean: 'الطلبية', kind: 'filler' },
      ],
    },
  },
  {
    id: 'cleanup-self-correction',
    task: 'text.cleanup',
    source: 'voice',
    text: 'فكرني اروح النادي الساعه خمسه لا سته بعد الشغل',
    vocabulary: [],
    recorded: {
      clean: 'فكرني أروح النادي الساعة ستة بعد الشغل.',
      franco_spans: [],
      replacements: [
        { raw: 'اروح', clean: 'أروح', kind: 'spelling' },
        { raw: 'الساعه خمسه لا سته', clean: 'الساعة ستة', kind: 'self_correction' },
      ],
    },
  },
  {
    id: 'cleanup-glossary',
    task: 'text.cleanup',
    source: 'typed',
    text: 'محتاج ابعت الانفويس للعيادة قبل الميتنج',
    vocabulary: [
      { term: 'invoice', kind: 'jargon', variants: ['انفويس', 'الانفويس'] },
      { term: 'meeting', kind: 'jargon', variants: ['ميتنج', 'الميتنج'] },
    ],
    recorded: {
      clean: 'محتاج أبعت الـ invoice للعيادة قبل الـ meeting.',
      franco_spans: [],
      replacements: [
        { raw: 'ابعت', clean: 'أبعت', kind: 'spelling' },
        { raw: 'الانفويس', clean: 'الـ invoice', kind: 'glossary' },
        { raw: 'الميتنج', clean: 'الـ meeting', kind: 'glossary' },
      ],
    },
  },
];

const ROUTE: readonly RouteSample[] = [
  {
    id: 'route-restaurant',
    task: 'route.workspace',
    source: 'voice',
    text: 'لازم أقعد مع الشيف نراجع منيو الشهر قبل الخميس',
    recorded: {
      workspace: 'W1',
      project: 'J1',
      confidence: 0.92,
      reason: 'فيها «الشيف» و«منيو الشهر» وده مشروع منيو رمضان في المطعم',
    },
  },
  {
    id: 'route-clinic',
    task: 'route.workspace',
    source: 'typed',
    text: 'أراجع الحجوزات بتاعة بكرة وأتأكد من التعقيم',
    recorded: {
      workspace: 'W2',
      project: null,
      confidence: 0.88,
      reason: 'الحجوزات والتعقيم كلام العيادة',
    },
  },
];

const ALL: readonly (CleanupSample | RouteSample)[] = [...CLEANUP, ...ROUTE];

/** The tasks that have samples to try. */
export const TRY_TASKS: readonly TaskKey[] = [...new Set(ALL.map(({ task }) => task))];

const publicOf = ({ id, task, text, source }: TrySample): TrySample => ({ id, task, text, source });

/** The samples of a task, in a stable order; none for a task without a prompt yet. */
export function trySamples(task: TaskKey): TrySample[] {
  return ALL.filter((sample) => sample.task === task).map(publicOf);
}

/** The request of a sample, for the task it belongs to; undefined when the task has no such sample. */
export function tryRequest(task: TaskKey, id: string): TryRequest | undefined {
  const sample = ALL.find((one) => one.id === id && one.task === task);
  if (!sample) return undefined;
  if (sample.task === 'text.cleanup') {
    const { messages, thirdParty } = renderCleanupRequest({
      raw: sample.text,
      source: sample.source,
      provenance: 'self',
      vocabulary: sample.vocabulary,
    });
    return {
      messages,
      thirdParty,
      output: { name: 'cleanup_result', schema: cleanupResultSchema },
      summarize: (answer) => cleanupResultSchema.parse(answer).clean,
      recorded: JSON.stringify(sample.recorded),
    };
  }
  const { messages, thirdParty, handles } = renderRouteRequest({
    text: sample.text,
    provenance: 'self',
    workspaces: WORKSPACES,
    recentCorrections: [],
  });
  return {
    messages,
    thirdParty,
    output: { name: 'route_result', schema: routeResultSchema },
    summarize: (answer) => {
      const decision = resolveRouteAnswer(routeResultSchema.parse(answer), handles);
      const workspace = WORKSPACES.find(({ id: one }) => one === decision.workspaceId);
      const project = workspace?.projects.find(({ id: one }) => one === decision.projectId);
      return [workspace?.name ?? '—', project?.name, decision.reason]
        .filter((part) => part !== undefined && part !== '')
        .join(' · ');
    },
    recorded: JSON.stringify(sample.recorded),
  };
}
