# SPIKE-08: Arabic search

**Question.** How do we find a note by words that are spelled, inflected or written differently, in Arabic and in Franco
(02-architecture §10.1, F3.5)?

**Result: go, with three changes to the plan.**

1. **Index three keys per word**, not one normalized text: the folded word, its light stem, and a *sound key* of its
   consonants. The sound key finds Franco and broken plurals (`fatoora`, فواتير and فاتورة are all `ftr`).
2. **Compute the keys in `packages/core` only.** Postgres stores them in an ordinary column that the `Repo` writes. There is
   no second version in SQL, so nothing can drift apart.
3. **Start without a vector index.** Comparing every chunk of a tenant is exact and took 249 ms (p95) for 50,000 chunks.

## Quality

Measured on 2026-12-20 with 300 invented searches for 60 invented notes, hidden among 20,000 others that share their words
([the searches](SPIKE-08-queries.tsv)). The rules were tuned on the first 200 searches only. The numbers are the searches whose
note was among the first ten results.

| Method | First 200 | Other 100 | Same words | Spelling | Other form | Franco, mixed | Typo |
|---|---|---|---|---|---|---|---|
| Words as typed | 32 % | 26 % | 90 % | 25 % | 15 % | 3 % | 28 % |
| `arabic` configuration of Postgres | 43 % | 35 % | 98 % | 63 % | 23 % | 3 % | 30 % |
| Folded letters | 44 % | 35 % | 90 % | 83 % | 15 % | 3 % | 28 % |
| Folded letters, then `arabic` | 47 % | 37 % | 95 % | 88 % | 18 % | 3 % | 30 % |
| Trigrams | 71 % | 60 % | 100 % | 100 % | 75 % | 3 % | 78 % |
| Sound key alone | 84 % | 73 % | 93 % | 93 % | 73 % | 90 % | 73 % |
| **Postgres: three keys and trigrams, in stages** | **90 %** | **85 %** | 98 % | 98 % | 80 % | 88 % | 88 % |
| **SQLite FTS5: three keys, in stages** | **95 %** | **96 %** | 98 % | 98 % | 93 % | 95 % | 90 % |

The last five columns are for the first 200 searches. Some of the other notes happen to have all the words of a search, so not
even the same words always give 100 %.

- Merging the lists of the single methods (RRF) made keyword search **worse**: 66 %, where an early form of the sound key
  alone found 78 %. A note with one of two words counted as much as a note with both. First look for notes with **all**
  words, by any key; then, in Postgres, for all words nearly (trigrams); then for any word.
- SQLite did better than Postgres. A likely reason is its ranking (`bm25`), which gives rare words more weight; `ts_rank`
  does not. This was not tested on its own.

## The keys

| Key | Rule |
|---|---|
| Folded word | NFKC, lower case, no harakat or tatweel; أ إ آ ٱ → ا, ى ئ → ي, ة → ه, ؤ → و, no ء; digits to 0–9; every other sign splits words |
| Stem | Without one prefix (ال, بال, كال or لل, also after و or ف) and one suffix (ات ين ون يه نا ها هم ه ي). At least three letters stay. A single و or ف stays too: cutting it turned فاتورة into اتور |
| Sound key | The consonants of the stem, without و ي ا. Letters that sound alike share one sign: س ص ث, ز ذ ظ, ت ط, د ض, ج گ چ. Double letters count once, and a key has at least two signs. A number is its own key |
| Sound key of Latin words | The same signs after Franco rules: `7` and `h`, `5` and `kh`, `3`, `2` and `q`, `sh`, `gh`, `6` and `t`, `9` and `s`; without vowels, `w`, `y`, `el`, and endings such as `-et`, `-at`, `-een`, `-eya` |

Left out of a search: في، من، على، مع، عن and `el`, `al`, `il`.

What it still misses: Egyptian spelling that changes a consonant (تنضيف for تنظيف is found only by its other words), two
swapped letters in the only rare word, a missing Franco digit (`e3lan` is fine, `elan` is not), a Franco `2` for a hamza
(`ta2meen` for تأمين, because `2` is read as ق), and the same thing in two languages (فاتورة for `invoice`). The last one is
for search by meaning; T2.2-01 should try a second key without the `2`.

## Speed

Postgres 17.12 with pgvector 0.8.7 in a local container, and SQLite 3.54.1 in Node, on a 16-thread workstation.

| 100,000 notes of 30 words | p50 | p95 | Index |
|---|---|---|---|
| Postgres, in stages | 14 ms | **1,204 ms** | 27 MB keys, 51 MB trigrams |
| SQLite FTS5, in stages (in memory) | 6 ms | 20 ms | not measured for this form |

Making the keys took 0.11 ms per note. The slow searches in Postgres are those that reach the later stages. This data is
unkind to them: it has only about 250 different base words, so one word is in a large share of all notes. With 20,000 short notes the p95
was 9 ms. T3.5-01 must measure again with realistic notes, and needs a time limit for the later stages.

| Nearest 10 of 100,000 chunks, `halfvec(1536)` | p95 | Found of the true 10 |
|---|---|---|
| Tenant with 50,000 chunks, no index | 249 ms | all |
| The same, HNSW with `relaxed_order` | 2 ms | 93 % |
| Tenant with 25,000 chunks, no index | 131 ms | all |
| The same, HNSW / with `relaxed_order` | 2 ms | 84 % / 94 % |
| Business with 1,000 chunks, no index | 10 ms | all |
| The same, HNSW / with `relaxed_order` | 2 ms / 30 ms | 4 % / 74 % |

The vectors are invented: 500 topics with noise, spread over all tenants. Real ones will give other numbers for recall, but
the time without an index does not depend on them. That time fits the target of 300 ms up to about 50,000 chunks, and the
result is always right. The index is fast, but it loses results for a small business even with `relaxed_order`, and it
takes as much space as the data (391 MB). All data was in memory; the server has less of it.

## What follows

- **T2.2-01** builds the three keys in `packages/core` from the table above, with a version number.
- **T3.5-01** adds the column of keys (`tsvector`, weights A, B, C), searches in stages and uses the 300 searches as a test.
- **T3.5-20** uses FTS5 with one column per key. The signs of the sound key must be letters, because FTS5 splits at others.
- **T3.5-90** decides whether search by meaning needs HNSW, with real embeddings. Until a tenant nears 50,000 chunks it
  does not.

## Not tested

- **Real searches.** There are none yet. The same author wrote the rules, the notes and the searches, and the notes are one
  sentence long, which makes the results look better than they will be. T3.5-90 brings a set of questions to check again.
- Search by meaning and its mix with keywords (RRF): no key for a model yet (T3.5-90).
- Trigrams on long texts. The notes here are as long as titles, so the plan uses trigrams for titles and names only.
- FTS5 in PowerSync's SQLite on phones and in the browser (SPIKE-01).
