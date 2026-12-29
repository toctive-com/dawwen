// SPDX-License-Identifier: AGPL-3.0-only
// Vitest (Vite) loads a file as text with `?raw`; tests use it for fixtures outside the package (no Node types here).
declare module '*?raw' {
  const text: string;
  export default text;
}
