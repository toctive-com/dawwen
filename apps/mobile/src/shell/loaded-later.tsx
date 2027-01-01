// SPDX-License-Identifier: AGPL-3.0-only
// A part of a screen that a browser loads when it first shows, not with the route. Expo Router loads the layouts of
// app/(tabs)/(w) at every start, also on the way of a signed-out visitor to the sign-in page, the first route of the web
// app (06-quality §5): what they show behind a link (the project list, the calendar) brings the models and the commands
// of @dawwen/core and stays out of it. Phones have one bundle and import the part itself (the `.native.tsx` loaders).
//
// Not React.lazy, for the reason in src/shell/tabs-frame.tsx. A chunk that fails to load is thrown while rendering, so
// the error boundary of the route says so and offers to try again; the next try loads it again.
import { type ComponentType, useEffect, useState } from 'react';

/** A component that renders nothing until `load` has given the real one, then the real one with the same props. */
export function loadedLater<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): ComponentType<Props> {
  let loaded: ComponentType<Props> | undefined;
  let loading: Promise<ComponentType<Props>> | undefined;
  const loadOnce = () => {
    loading ??= load().then(
      (part) => (loaded = part),
      (error: unknown) => {
        loading = undefined;
        throw error;
      },
    );
    return loading;
  };
  return function LoadedLater(props: Props) {
    const [Loaded, setLoaded] = useState(() => loaded);
    const [failure, setFailure] = useState<Error>();
    useEffect(() => {
      if (Loaded) return;
      let current = true;
      loadOnce().then(
        (part) => {
          if (current) setLoaded(() => part);
        },
        (error: unknown) => {
          if (current)
            setFailure(() => (error instanceof Error ? error : new Error(String(error))));
        },
      );
      return () => {
        current = false;
      };
    }, [Loaded]);
    if (failure) throw failure;
    return Loaded ? <Loaded {...props} /> : null;
  };
}
