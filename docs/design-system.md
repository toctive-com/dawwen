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

## Tokens

Colours, spaces, corners, text sizes, shadows and durations are in `packages/ui/src/tokens.ts`. A screen uses their names
and has no values of its own.

```tsx
const colors = COLORS.light;
<Text style={[textStyle('body', script, web), { color: colors.text, padding: SPACING.lg }]}>
```

The same values are CSS variables in `apps/mobile/public/tokens.css` (`--color-text`, `--space-lg`,
`--text-body-arabic-size`). There the system chooses the theme, and `data-theme="light"` or `"dark"` on `<html>` overrides
it. A component of the app uses `useTheme()` instead.

| Colours | Use |
|---|---|
| `background`, `surface`, `raised` | The page; cards and fields; sheets, dialogs and toasts |
| `text`, `muted` | Text, and less important text |
| `accent`, `danger`, `warning`, `success` | Text, icons or the fill of a button; text on the fill uses `onAccent` and so on |
| `control`, `focus` | The edge of a field; the ring of the keyboard focus |
| `border` | Decoration only: it is too faint to carry a meaning |

- There are four themes: light, dark, and each with high contrast. A test checks every text colour on every background:
  at least 4.5:1, and 7:1 with high contrast. Edges have at least 3:1 and 4.5:1.
- Never show a meaning by colour alone: add an icon or a label.
- Arabic text is 1 larger than Latin, and captions 2, because its letters look smaller.
- Take durations from `motionDuration(speed, isReduced)`. Without motion they are 0.

### Themes

```tsx
const { colors, isDark } = useTheme();
const { accent, onAccent } = useAccent();
```

- `useTheme()` gives the colours of the moment. Never read `COLORS.light` in a screen.
- `useAccent()` gives the colour of the business inside `<WorkspaceColorProvider color={workspace.color}>`, and the colour of
  the app elsewhere.
- The setting is `light`, `dark` or `system` (the default): `useThemeSetting()` in `apps/mobile/src/theme.tsx`. High contrast has no
  setting here: it follows the device.
- The browser and the desktop app remember the setting on the device. `public/theme.js` reads it before the first paint, so
  nothing flashes. A phone forgets it when the app closes. `user_settings.theme` takes over on every device once settings are
  synced (T0.5-07).

### Colours of the businesses

Each workspace has one of 12 colours and one of 25 icons. The database holds the name (`workspaceColorSchema` and
`workspaceIconSchema` in `packages/core`), never a hex value.

```tsx
const color = WORKSPACE_COLORS[theme][workspace.color];
<Text style={{ backgroundColor: color, color: textOn(color) }}>
```

- They work as a fill and as text on every background of their theme. In CSS they are `--workspace-blue` and
  `--on-workspace-blue`.
- Many people cannot tell some of them apart, so always show the icon or the name of the business too.
- The icon names are from [Lucide](https://lucide.dev). The component that draws them comes with T0.2-06.
- A new name needs a database migration.

**To change a token**, edit `tokens.ts` and run `pnpm design-tokens`. A test fails when the CSS file is old. Open
`/dev/tokens` in a development build to see all themes.
