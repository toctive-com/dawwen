// SPDX-License-Identifier: AGPL-3.0-only
// The project list in a browser, loaded when the layout of a workspace first shows (src/shell/loaded-later.tsx), so the
// first route of the web app stays small. Phones keep it in their one bundle: project-list-loader.native.tsx.
import { loadedLater } from '../shell/loaded-later';
import type { ProjectList as List } from './project-list';

/** Nothing until the list is there; then the list. */
export const ProjectList = loadedLater<Parameters<typeof List>[0]>(() =>
  import('./project-list').then((part) => part.ProjectList),
);
