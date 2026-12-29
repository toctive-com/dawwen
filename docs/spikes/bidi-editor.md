# Editing a title and a body in Arabic and English, in place (T4.2-15)

**Question.** How do we edit the title and the body of an item in place on iOS, Android, the web and the desktop
(E4 F4.2 Behavior 8)? Each paragraph needs its own direction. The caret and the selection must move logically. Mixed
Arabic, English and digits must stay in order. Checklist lines must render as rows inside the editor. Three ways were
named: inputs per paragraph, a rich-text component, or `contenteditable dir=auto` on the web.

**Result: go, with inputs per segment. No-go for a rich-text component and for `contenteditable`.** The body is cut
into segments (`bodySegments` in `@dawwen/core`). A run of prose lines is one multi-line `TextInput`, and each
checklist line is a row with a box and an input of one line. The system then handles the direction of each paragraph,
the caret and the selection inside a segment. Our code handles only the borders between segments. On the web this was
tried in `/dev/editor` with no new dependency. The phones are not tried yet (see "Not tried"). Seven rules follow:

1. **Give a multi-line input no `writingDirection` and no `textAlign` once it has text.** react-native-web renders
   it as a `<textarea dir="auto">`. Chrome lays that out as `unicode-bidi: plaintext`, so each paragraph takes the
   direction of its own first letter. One forced direction puts English lines on the right and turns `123 456` into
   `456 123`. `TextArea` of `@dawwen/ui` already follows this rule.
2. **An input of one line (the title, the label of a row) uses `contentStyle(text, fallback)`.** That covers the
   placeholder on iOS (RTL.md rule 4).
3. **Take the direction of a body line from its label** with `lineDirections(bodyLines(body), fallback)`. The `x`
   of `- [x] جبنة` is the first letter of the line, so the raw line reads as English. This was found in the trial.
   It is also one more reason against an editor that shows the Markdown marks.
4. **The box of a row stands where its label starts.** An Arabic row in English has its box on the right, as the
   `- [ ]` of the same line in a textarea. Use `flexDirection: 'row-reverse'` when the direction of the label is not
   that of the interface.
5. **A line without letters goes from left to right** (`123 456`, `3:30`, an empty line). That is what Chrome does,
   and what Android does with its default heuristic (`FIRSTSTRONG_LTR`). Pass `'ltr'` as the fallback when you show
   a body that is not being edited, so the view and the editor agree.
6. **A textarea of the web does not grow with its text.** Set its height from `onContentSizeChange`.
7. **Moving the focus between segments is our job.** Enter at the end of a row makes the next row and focuses it.
   Backspace in an empty row turns it into an empty prose line, but the trial then lost the focus. T4.2-18 must
   focus that line. Give segments keys by the index of their first line, so that typing inside one segment does not
   mount it again.

## How

On 2026-12-30, in Chrome on Linux, at a window 1300 wide:

- A plain HTML page with the same mixed text in five editors: a textarea that inherits `dir="rtl"`, a textarea with
  `dir="auto"`, one with `unicode-bidi: plaintext`, a `contenteditable` with `dir="auto"`, and one with
  `unicode-bidi: plaintext`. Positions were read from screenshots. Caret moves were made with `Selection.modify`
  and with real key presses.
- The trial page `/dev/editor` of the Expo web app (Expo SDK 58, React Native 0.88.2, react-native-web 0.21.4), in
  English and in Arabic. Text was typed with real key events. Boxes were ticked, rows were added with Enter and
  removed with Backspace. Directions, styles and focus were read with scripts.

`pnpm web:budget` after the change: 599.7 kB of 700 kB. The helpers are in the shared chunk (about 1 kB before gzip).
The trial page is a chunk of its own, loaded only at `/dev/editor`.

## Results

### Editors of the web, with the interface in Arabic

The text was `اطلب offer من المورد` / `Send the invoice to Hassan by 3:30` / `123 456` / `- [ ] لبن 2 كيلو`.

| | English line | `123 456` | Arabic lines |
|---|---|---|---|
| textarea, `dir` of the page (rtl) | on the right | shown as `456 123`, on the right | on the right |
| textarea `dir="auto"` (what react-native-web renders) | **on the left** | **`123 456`, on the left** | on the right |
| textarea `unicode-bidi: plaintext` | on the left | `123 456`, on the left | on the right |
| `contenteditable dir="auto"` | on the right: one direction for the whole element, from its first letter | shown as `456 123` | on the right |
| `contenteditable` with `unicode-bidi: plaintext` | on the left | `123 456`, on the left | on the right |

The computed style of the `dir="auto"` textarea is `unicode-bidi: plaintext`. This is the style sheet of the browser,
not ours.

### Caret and selection in Chrome

| What | Result |
|---|---|
| Left arrow from offset 4 of `اطلب offer من المورد` (real keys) | 5, 6, 7: logical, also inside the English run |
| Left arrow through a whole Arabic line (`Selection.modify`) | 0, 1, 2 … 20, then to the next line |
| Shift+Left, then Shift+End | the selection grows logically, to the end of the paragraph (7–20) |
| Home and End | start and end of the paragraph (0 and 20; 21 and 55 on the next line) |
| Selection over two paragraphs of one editor (`contenteditable`, `Selection.modify`) | works; the selected text keeps the break |

Chrome on Linux moves the caret **logically** everywhere. Behavior 8 says "arrow keys follow visual order within a
run". No platform needs code from us for either way. T4.2-17 should keep the behaviour of the platform and not
write its own arrow handling inside a segment.

### The trial page `/dev/editor`

| What | English interface | Arabic interface |
|---|---|---|
| Title `اطلب offer من المورد` | on the right (`writingDirection: rtl`) | on the right |
| Prose `Send the invoice…` / `الدفعة 1500 جنيه، رقم الفاتورة INV-2026-07` | left / right | left / right |
| Typed `Total: 12 items مع حسن`, then `123 456` | – | left, left; the textarea grew by its lines |
| Row `لبن 2 كيلو` | box on the right, beside the label | box on the right |
| Row `Bread` | box on the left | box on the left |
| Tap a box | ticks that line only (`toggleChecklistText`) | same |
| Enter at the end of a row | a new empty row, focused | – |
| Backspace in the empty row | it becomes an empty prose line; **focus lost** | – |
| Errors in the console | none | none |

### The three ways

| | Inputs per segment (chosen) | Rich-text component | `contenteditable dir=auto` |
|---|---|---|---|
| Direction per paragraph | the system, inside each input | depends on the library | **no**: one direction for the element. It works only with `unicode-bidi: plaintext` |
| Phones | the native input of the system, its keyboard, autocorrect and handles | `react-native-enriched` 0.8.1 is native but 0.x. `@10play/tentap-editor` 1.2.0 and `react-native-pell-rich-editor` 1.10.0 run in a WebView (`react-native-webview`, not in the app) | none; the web only, so two editors |
| Web bundle | nothing new | `react-native-enriched` and tentap bring TipTap and ProseMirror (`@tiptap/*` 3.x). That is too heavy for the item screen without a split | nothing new |
| Body format | Markdown stays text; replacing a segment keeps the rest byte for byte | the editor has its own document model; Markdown must be turned into it and back | text plus our own rows |
| Selection over a row and prose | **no**, each segment has its own selection | yes | yes |
| Checklist rows | our own rows, with the box, the drag and the screen-reader role we choose | through an extension of the library | our own, but inside the editable DOM, which is fragile |

The rich-text packages were read from npm on 2026-12-30 (version, licence, dependencies). They were not installed
or run. We need no bold or links in a body, so we do not pay for a document model.

## Decision

T4.2-17 builds the editor on `bodySegments`, `replaceSegment`, `replaceChecklistLabel` and `lineDirections`, and on
the seven rules. T4.2-18 builds the rows (the command `toggleChecklistLine` over `toggleChecklistText`, dragging,
Enter and Backspace with focus, and turning a typed `- [ ] ` into a row with the caret in it). What we give up: a
selection cannot reach from prose into a row. Copying the whole body needs an action in the menu of the body.
`/dev/editor` is the trial; it is not the editor of the app.

## Not tried (owner items)

These need a phone or a simulator. Until they pass, T4.2-15 stays "doing".

- **iOS (simulator and iPhone):** a multi-line `TextInput` with no `writingDirection` puts each paragraph on its own
  side, Arabic and English. Check this live after a change of language (RTL.md). Also check that the caret and the
  selection handles move logically across `offer` inside Arabic, with the Arabic keyboard and with a hardware keyboard.
- **Android (emulator and the owner's mid-range phone):** the same. Also check that Backspace in an empty row sends
  `onKeyPress` with Gboard and with the Samsung keyboard (soft keyboards do not always send it), and that
  `onSubmitEditing` with `submitBehavior="submit"` makes a new row and leaves the keyboard open.
- **Composition (IME):** moving the focus to a new row while a word is still being composed must not lose or
  double the word.
- **The desktop app** (WKWebView, WebView2, WebKitGTK), Safari and Firefox: `<textarea dir="auto">` gives each
  paragraph its own direction, as in Chrome.
- **A read-only `Text` with several paragraphs** (a body that is not being edited) on the phones: whether React
  Native orders each paragraph by itself, or the view must be cut into lines with `lineDirections`.
