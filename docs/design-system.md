# Design system

`packages/ui` is the source of the design of every screen. This page grows with feature F0.2.

## Typeface

The app uses IBM Plex Sans Arabic and IBM Plex Sans (D-060) in the weights 400, 500, 600 and 700.

```tsx
const style = fontStyle({ script: scriptOf(text), size: 17, weight: 'medium', web: Platform.OS === 'web' });
```

- A text with at least one Arabic letter or Arabic-Indic digit uses the Arabic font, also for its Latin words and Western
  digits. Other text uses the Latin font.
- Line height is 1.65 × the size for Arabic and 1.4 × for Latin, so stacked marks do not touch the next line.
- Arabic is never smaller than 15.
- Never add letter spacing or italics to text that may be Arabic: spacing breaks the joined letters, and the typeface has
  no Arabic italic.

| Platform | Files | Where |
|---|---|---|
| Web and desktop | WOFF2 of IBM, served by the app itself | `apps/mobile/public/fonts` |
| Android and iOS | TTF in `@expo-google-fonts/*`, built into the app | `expo-font` in `apps/mobile/app.config.ts` |

A browser shows text in a system font until the files arrive, and downloads only the weights that a page uses. A new
weight or file on Android and iOS needs a new build.

**To check a change**, open `/dev/typography` in a development build. It shows Egyptian text, marks, both kinds of digits and
mixed directions; the coloured boxes are the lines, and no mark may be cut. Checked in Chrome. Not checked yet on Android
and iOS.

**Licence.** The fonts are © IBM Corp. under the SIL Open Font License 1.1
([text](../apps/mobile/public/fonts/OFL.txt)), not the AGPL. "Plex" is a reserved name: a changed file may not use it, so do
not subset or edit the files. To update them, copy the files again from `@ibm/plex-sans-arabic`
(`fonts/complete/woff2`) and `@ibm/plex-sans` (`fonts/split/woff2`, `Latin1`).
