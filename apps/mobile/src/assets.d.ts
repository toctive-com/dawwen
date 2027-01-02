// SPDX-License-Identifier: AGPL-3.0-only
// Sound files that Metro bundles as assets: an import gives the asset's number, which `expo-audio` plays.
declare module '*.mp3' {
  const asset: number;
  export default asset;
}
