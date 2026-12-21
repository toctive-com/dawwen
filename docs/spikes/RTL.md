# Right to left while the app runs (T0.2-01)

**Question.** Can the app change between Arabic and English without a restart, or must it call `I18nManager.forceRTL` and load
again?

**Result: live, on Android, iPhone and the web.** One root view with the style `direction`, and the `LocaleProvider` of Expo Router around the
navigation. Forcing the direction of the phone and starting again gave nothing more. Five rules follow:

1. **Never read `I18nManager`.** It has the direction from when the app started. A lint rule refuses it.
2. **On the web, the style is not enough.** `start` and `end` stay on the left until the root also has `dir`, and dialogs,
   which are outside the root, follow `<html dir>`.
3. **A horizontal list must start again** (`key={direction}`). Otherwise it stays at the wrong end.
4. **On iOS, an empty input shows its placeholder on the left** in both methods. With `writingDirection` or `textAlign` it is right.
5. **Phones turn `textAlign: 'left'` and `'right'` around in a `Text`** whose layout goes from right to left, and not in a `TextInput`.
   This was found later, in the pictures of [SPIKE-16](SPIKE-16.md): the trial here had no text with an alignment. Use `start` and `end`.

## How

A test app with a row, an absolute box, a horizontal list, texts, inputs, a row that can be swiped, a second screen and a dialog.
It changed its direction itself, first on a phone that starts left to right, then after `forceRTL(true)` and a new start. A script
measured positions, swiped (`adb`, Maestro) and took pictures. 2026-12-20, release builds, Expo SDK 58, React Native 0.88.2,
react-native-screens 4.31.0, on runners of GitHub: Android 15 emulator, iPhone 17 simulator. The web was Chrome on Linux.

On phones the measured positions are those of the layout, not of the drawn picture, and the iPhone simulator needed several
seconds to draw. So the table counts pictures, and says where there is none.

## Results

"Live" changed the direction while the app ran. "Forced" is the same after `forceRTL(true)` and a new start.

| What, in Arabic | Android live | Android forced | iPhone live | iPhone forced | Web live |
|---|---|---|---|---|---|
| Row starts on the right | yes | yes | yes | yes | yes |
| `start: 0` is on the right | yes | yes | yes | yes | only with `dir` |
| Title and arrow back of the header | yes, arrow turned | yes, arrow turned | yes, arrow turned | yes, arrow turned | not looked at |
| Horizontal list starts on the right | with `key` | with `key` | with `key` | with `key` | yes |
| Text without alignment is on the right | yes | yes | yes | yes | not looked at |
| Placeholder is on the right | yes | yes | only with rule 4 | only with rule 4 | not looked at |
| Typed text follows its own language | yes | yes | yes | yes | not looked at |
| Dialog (`Modal`) starts on the right | yes | yes | measured, no picture | measured, no picture | only with `<html dir>` |
| Swipe back from the right edge | the system goes back from both edges | same | yes, 1 try | yes, 2 tries | – |
| Swipe back from the left edge | same | same | no, as it should, 1 try | same | – |

On the web, all cells are measured positions; there are no pictures.

| Left edge, after the change to Arabic | Without the fix | With it |
|---|---|---|
| First item of the horizontal list, Android (window 412 wide) | 1311, far outside | 324 |
| The same on the iPhone | pictures show items 7 to 11 | pictures show 1 to 5 |
| Box with `start: 0`, web (window 500 wide) | 12 | 428 |
| First item of the dialog **in English**, web | 458, because the page says `dir="rtl"` | 0 |

English works in the same way on a phone that was forced to right to left.

**Rows that can be swiped.** `ReanimatedSwipeable` places its actions by `I18nManager.isRTL`, so a live change leaves "left" and
"right" as they were. Our list row (T0.2-06) must choose the action by `useI18n().direction`.

**The edge on the iPhone is narrow.** In Arabic, a swipe that began at 99 % of the width went back both times. One at 98 % did once and did not once; one at 100 % never did, but that may be outside the screen.

## Not tried

- A real phone, an iPad, Safari and Firefox. Tried since then, with T0.3-04: the desktop app changes the direction while it
  runs, on Linux, macOS and Windows (`apps/desktop/test/app.integration.test.ts`).
- Tabs, drawers and menus of the system, which we do not have yet, and the dialogs and the share sheet of the system: they may
  follow the language of the phone.
- The cursor and the selection while typing.
