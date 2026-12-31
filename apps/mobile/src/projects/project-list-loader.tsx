// SPDX-License-Identifier: AGPL-3.0-only
// The project list in a browser. Expo Router loads the layouts of app/(tabs)/(w) at every start, also on the way of a
// signed-out visitor to the sign-in page, the first route of the web app (06-quality §5). So the list, with the models
// and the commands of @dawwen/core behind it, loads when the layout first shows, not with the layout. Phones keep it in
// their one bundle: project-list-loader.native.tsx.
//
// Not React.lazy, for the reason in src/shell/tabs-frame.tsx. A chunk that fails to load is thrown while rendering, so
// the error boundary of the route says so and offers to try again; the next try loads it again.
import { type ComponentProps, type ComponentType, useEffect, useState } from 'react';
import type { ProjectList as List } from './project-list';

type Props = ComponentProps<typeof List>;

let loaded: ComponentType<Props> | undefined;
let loading: Promise<ComponentType<Props>> | undefined;

function loadList(): Promise<ComponentType<Props>> {
  loading ??= import('./project-list').then(
    ({ ProjectList }) => (loaded = ProjectList),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/** Nothing until the list is there; then the list. */
export function ProjectList(props: Props) {
  const [Loaded, setLoaded] = useState(() => loaded);
  const [failure, setFailure] = useState<Error>();
  useEffect(() => {
    if (Loaded) return;
    let current = true;
    loadList().then(
      (list) => {
        if (current) setLoaded(() => list);
      },
      (error: unknown) => {
        if (current) setFailure(() => (error instanceof Error ? error : new Error(String(error))));
      },
    );
    return () => {
      current = false;
    };
  }, [Loaded]);
  if (failure) throw failure;
  return Loaded ? <Loaded {...props} /> : null;
}
