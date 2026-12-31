# Store listing texts

What the App Store and Google Play show for Dawwen, in Arabic (`ar/`) and English (`en/`) (E0 F0.7, T0.7-11). One
file per field, pasted into the store console as it is. `pnpm check:store` (part of `pnpm check`) fails when a field is
missing, empty or over its store's limit.

| File                    | Store field                                           | Limit (characters) |
| ----------------------- | ----------------------------------------------------- | ------------------ |
| `name.txt`              | App Store name, Google Play app name                  | 30                 |
| `subtitle.txt`          | App Store subtitle                                    | 30                 |
| `promotional_text.txt`  | App Store promotional text (changes without a review) | 170                |
| `keywords.txt`          | App Store keywords, separated by commas alone         | 100                |
| `short_description.txt` | Google Play short description                         | 80                 |
| `description.txt`       | App Store description, Google Play full description   | 4000               |

The stores count code points, so a shadda or another Arabic mark is a character of its own. In the consoles, `ar/`
is the Arabic localization and `en/` is English (U.S.); Arabic is the primary language of the listing.

**Tone (D-061).** Light Egyptian for the conversational lines, clear words for feature names, as in the app. Describe
only what the build in the store does: the texts are reviewed by the owner against that build before each submission
(public listing in M7, T0.7-12). The "What's new" text of a release comes from its release notes
([docs/release.md](../../../docs/release.md#release-notes)).

## Verify shipped before submission (T0.7-12)

The texts describe the app as planned for its public listing, and some features are not built yet. Before each
submission, check every line below against the build being submitted; drop or reword a line whose feature has not
shipped in that build. The owner signs this off with the submission.

| Claim (ar / en)                                                                   | Feature                                                                           | Planned |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------- |
| «بيفهم … الفرانكو» / Franco-Arabic                                                | Franco detection and transcription (F2.1)                                         | M1      |
| «بكرة بعد الضهر» … / dates the way Egyptians say them                             | Egyptian date expressions (F2.4)                                                  | M1      |
| «في الشغلانة والمشروع الصح» / files under the right business and project          | Structured extraction and filing (F2.3, F2.9)                                     | M1      |
| «شاشة النهارده» / the Today screen with your plan                                 | Today (F4.7, M1) and the daily plan (F5.1, M2)                                    | M1 / M2 |
| «مراجعة أسبوعية» / a weekly review                                                | Weekly review (F6.1)                                                              | M3      |
| «أهداف كبيرة تتقسم لخطوات صغيرة» / goals broken into steps, tasks linked to goals | Goal Tree and breakdown (F7.1, F7.3)                                              | M3      |
| «مواقيت الصلاة» / prayer times                                                    | Prayer-time anchors (F5.6)                                                        | M1      |
| «مواسم زي رمضان» / seasons such as Ramadan                                        | Ramadan lite (D-040, M1); seasons and full Ramadan mode (F7.2, M6)                | M1 / M6 |
| «تقدر ترجع فيه» / every change says why and can be undone                         | Explanations and undo (F2.9, F3.4)                                                | M1      |
| «مفيش رسالة بتتبعت لحد من غير ما توافق» / nothing sent without confirmation       | Confirmed external sends (D-033, F9.5)                                            | M4      |
| «يتقفل بالبصمة أو الوش» / locks with Face ID or fingerprint                       | App lock (D-045, F0.4)                                                            | M1      |
| «التسجيل يفضل شغال من غير ما تفتحه» / recording works without opening it          | Capture shortcuts without unlocking the app (D-067, M1); lock-screen widgets (M5) | M1 / M5 |
| «الويب وسطح المكتب» / the web and the desktop                                     | Web app and desktop shell (F0.7)                                                  | M0      |
