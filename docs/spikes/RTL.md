# Right to left while the app runs (T0.2-01)

**Question.** Can the app change between Arabic and English without a restart, or must it call `I18nManager.forceRTL` and load
again?

**Result: live, everywhere.** One root view with the style `direction`, and the `LocaleProvider` of Expo Router around the
navigation. Forcing the direction of the phone and starting again gave nothing more. Four rules follow:

1. **Never read `I18nManager`.** It has the direction from when the app started. A lint rule refuses it.
2. **On the web, the style is not enough.** `start` and `end` stay on the left until the root also has `dir`, and dialogs,
   which are outside the root, follow `<html dir>`.
3. **A horizontal list must start again** (`key={direction}`). Otherwise it stays at the wrong end.
4. **On iOS, an empty input shows its placeholder on the left** in both methods. With `writingDirection` or `textAlign` it is right.

## How

A test app with a row, an absolute box, a horizontal list, texts, inputs, a row that can be swiped, a second screen and a dialog.
It changed its direction itself, first on a phone that starts left to right, then after `forceRTL(true)` and a new start. A script
measured positions, swiped (`adb`, Maestro) and took pictures. 2026-12-20, release builds, Expo SDK 58, React Native 0.88.2,
react-native-screens 4.31.0, on runners of GitHub: Android 15 emulator, iPhone 17 simulator. The web was Chrome on Linux.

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
| Dialog (`Modal`) starts on the right | yes | yes | yes | yes | only with `<html dir>` |
| Swipe back from the right edge | yes, from both edges | yes, from both edges | yes | yes | – |
| Swipe back from the left edge | yes | yes | no, as it should | no, as it should | – |

English works in the same way on a phone that was forced to right to left.

**Rows that can be swiped.** `ReanimatedSwipeable` places its actions by `I18nManager.isRTL`, so a live change leaves "left" and
"right" as they were. Our list row (T0.2-06) must choose the action by `useI18n().direction`.

**The edge on the iPhone is narrow.** A swipe that began at 99 % of the width went back. One at 98 % did once and did not
once; one at 100 % never did. Each was tried once.

## Not tried

- A real phone, an iPad, Safari, Firefox and the desktop app. The desktop app shows the web version in the web view of the system.
- Tabs, drawers and menus of the system, which we do not have yet, and the dialogs and the share sheet of the system: they may
  follow the language of the phone.
- The cursor and the selection while typing.
