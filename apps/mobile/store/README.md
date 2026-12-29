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
