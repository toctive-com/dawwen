# SPIKE-16: one layout for phones, tablets and windows

**Question.** Can one app show a list and its detail side by side on tablets and in wide windows, and keep what somebody typed when the
window changes (02-architecture §10.1, D-100)?

**Result: go, with React Native and Expo Router alone.** The width of the window chooses between three classes, with borders at 600 and
1024. The list and the detail stay mounted, so nothing is lost. Five things follow, and all are in the code:

1. **The chosen thing needs a route of its own** below the `_layout` that holds the list. With a parameter of one route, the router adds
   no step back, and Back leaves the page.
2. **Ask `useSegments()` whether something is chosen.** After `dismissTo()` the parameters still name it.
3. **Android needs `density` and `fontScale` in `configChanges`** (`apps/mobile/plugins/keep-open.ts`). Expo leaves them out, and Android then opens
   the screen again: the draft was gone each time.
4. **A phone on its side is `medium`.** That is wanted: there is room for both parts, but not for much else.
5. **`orientation: 'default'`, `ios.supportsTablet: true` and `ios.requireFullScreen: false`** are all that the config needs for tablets.

The pictures also showed that Arabic texts started on the left on phones (rule 5 in [RTL.md](RTL.md)). That is corrected.

## How

The page `/dev/layout` has 30 notes and a field for a draft. A script chose a note, typed «كلام draft» and changed the window, in Arabic
and in English. 2026-12-20, release builds, Expo SDK 58, React Native 0.88.2, Maestro 2.14.0, on runners of GitHub: Android 15 emulator,
and simulators with iOS 26.5. The web was Chrome on Linux.

## Results

| What | Android | iPad mini | iPad Pro 13" | iPhone 17 | Web |
|---|---|---|---|---|---|
| Class upright → on its side | compact → medium | medium → expanded | expanded → expanded | compact → medium | – |
| Class follows a new size of the window | yes: 411, 800 and 1067 wide, calculated from pixels and density | – | – | – | yes: 1200, 1024, 1023, 600, 599 and 360 wide |
| List on the right in Arabic, on the left in English | yes | yes | yes | yes, on its side | yes |
| Note and draft stay | yes | yes | yes | yes, tried in English only | yes, with the place in the list |
| Back leads to the list | yes, the key of the system | – | – | – | yes, also after a link |
| Draft stays after a new density and larger letters | only with rule 3 | – | – | – | – |

Maestro checked the classes, the note and the draft. The sides and the texts were read from the pictures, and the web was measured with a
script in Chrome. The values for iOS come from two runs, because in each run some devices missed the first tap (see below).

**Maestro** turns the simulator of an iPad and types Arabic on both systems. On Android, `adb shell wm size` and `wm density` make a tablet or an
unfolded phone out of any emulator while the app runs, so CI needs no second one. On a small phone on its side, the keyboard of Android can
cover the whole page: call `hideKeyboard` before turning.

**A tap that did nothing on iOS.** In 5 of 11 starts, the first tap on a note was lost, on another device in each run. There, `simctl` started the
app and Maestro joined later. In a third run Maestro started the app itself: 24 of 24 first taps worked, on an iPhone and an iPad, in both
languages, at once and after 5 seconds. So we found no fault in the app, but not the cause either. Let Maestro start the app.

## Not tried

- Two apps next to each other, windows on an iPad, a phone that really folds, and a recording that goes on. A person does this:
  [the checklist](../qa/checklists/F0.2-tablets.md).
- The desktop app. Its window shows the web version and can be 360 wide. The first real page with two parts tests it (`T4.7-18`).
- Safari and Firefox.
