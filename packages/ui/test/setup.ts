// SPDX-License-Identifier: AGPL-3.0-only
// jsdom does not know media queries. Every browser does, and react-native-web asks for "reduce motion" with one.
window.matchMedia = (media) =>
  Object.assign(new EventTarget(), {
    media,
    matches: false,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
  });
