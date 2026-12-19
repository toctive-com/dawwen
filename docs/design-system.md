# Design system

`packages/ui` is the source of the design of every screen. This page grows with feature F0.2.

## Typeface

The app uses IBM Plex Sans Arabic and IBM Plex Sans (D-060) in the weights 400, 500, 600 and 700.

```tsx
const script = scriptOf(text, direction === 'rtl' ? 'arabic' : 'latin');
const style = fontStyle({ script, size: 17, weight: 'medium', web: Platform.OS === 'web' });
```

- A text with at least one Arabic letter or Arabic-Indic digit uses the Arabic font, also for its Latin words and Western
  digits. Other text with letters uses the Latin font. A text without letters, such as an amount or a time, uses the font
  of the interface language.
- Line height is 1.65 × the size for Arabic and 1.4 × for Latin; the files ask for 1.5 and 1.3. The marks of everyday text
  fit. Some words with all their marks reach out of the line: «ٱللَّٰهِ» by 0.15 × the size above it, «جٍ» by 0.3 × below it.
  So never cut a text at the edge of its line: leave room around it in a box with `overflow: 'hidden'`.
- Arabic is never smaller than 15.
- Never add letter spacing or italics to text that may be Arabic: spacing breaks the joined letters, and the typeface has
  no Arabic italic.

| Platform | Files | Where |
|---|---|---|
| Web and desktop | WOFF2 of IBM, served by the app itself | `apps/mobile/public/fonts` |
| Android and iOS | TTF in `@expo-google-fonts/*`, built into the app | `expo-font` in `apps/mobile/app.config.ts` |

The releases differ (Arabic 1.005 on the web and 1.101 on phones, Latin 3.006 and 3.201), but the heights of their lines
and marks are the same.

A browser shows text in a system font until the files arrive, and downloads only the weights that a page uses. A new
weight or file on Android and iOS needs a new build.

**To check a change**, open `/dev/typography` in a development build. It shows Egyptian text, marks, both kinds of digits and
mixed directions; the coloured boxes are the lines, and no mark may be cut (reaching out of a box is fine). Checked in Chrome. Not checked yet on Android
and iOS.

**Licence.** The fonts are © IBM Corp. under the SIL Open Font License 1.1
([text](../apps/mobile/public/fonts/OFL.txt)), not the AGPL. "Plex" is a reserved name: a changed file may not use it, so do
not subset or edit the files. To update them, copy the files again from `@ibm/plex-sans-arabic`
(`fonts/complete/woff2`) and `@ibm/plex-sans` (`fonts/split/woff2`, `Latin1`).
